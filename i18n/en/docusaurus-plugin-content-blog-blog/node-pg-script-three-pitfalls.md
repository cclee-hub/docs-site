---
title: "node-postgres check script fails? 42P08, FOR UPDATE, exit"
description: "One parameter as both uuid column and string concat gives 42P08; aggregates reject FOR UPDATE; process.exit() in finally eats output — three pg fixes."
date: 2026-12-13
tags: [PostgreSQL, Node.js, psql]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "How do I fix 42P08 inconsistent types deduced for parameter?"
    a: "The same $N is used in two type contexts — a uuid column and a 'xx-' || $1::text concat — so Postgres cannot deduce one type. Split the uses into two independent parameters (pass the same value twice) instead of letting one parameter serve two types."
  - q: "Why can't aggregate queries use FOR UPDATE?"
    a: "Postgres rejects it with 0A000: FOR UPDATE locks rows, and an aggregate result is not a row. For 'data must not change while I sum it', lock the referenced detail rows first (FOR UPDATE on the owning rows), then run the aggregate separately in the same transaction."
---

While writing a database-level check script (straight pg connection, assertion-based) for a Node.js + PostgreSQL service, three failures appeared together: a parameter type-inference error, an aggregate locking error, and the most deceptive one — the script "failed" without printing any failure information, leaving only a cleanup-phase error.

## TL;DR

Three pitfalls, three fixes: ① the same `$1` feeding both a uuid column and a `'xx-' || $1::text` concat → `42P08 inconsistent types deduced for parameter` → split into two independent parameters; ② `FOR UPDATE` on an aggregate query → `0A000 FOR UPDATE is not allowed with aggregate functions` → lock the referenced detail rows, run the aggregate separately; ③ `process.exit()` inside `finally` truncates stdout buffering and the propagating exception → use `process.exitCode = N` and let the process exit naturally.

## Symptoms

1. The check query reports `42P08 inconsistent types deduced for parameter $1`
2. The locked aggregate reports `0A000 FOR UPDATE is not allowed with aggregate functions`
3. On failure, the output contains only the cleanup phase's `25P02 current transaction is aborted` — real assertion failures and PASS output are all lost

Item 3 is the most deceptive: exit runs inside finally, stdout never flushes, and the in-flight exception is cut off — the visible error is transaction-abort fallout, unrelated to the real fault.

## Root causes and fixes: 42P08, FOR UPDATE, exit

**① One parameter, two inferred types.** Postgres infers parameter types per use site: `id = $1` infers uuid, `'ref-' || $1::text` infers text — one parameter, two types, 42P08. Split into two parameters, same value twice:

```ts
// before: "select * from t where id = $1 and ref = 'ref-' || $1::text", [id]
// after:  same value as two parameters, each in its own role
await client.query(
  "select * from t where id = $1 and ref = 'ref-' || $2::text",
  [id, id],
);
```

**② Aggregates have no rows to lock.** `FOR UPDATE` locks returned rows; `sum()` returns a single aggregate value, not table rows, so Postgres rejects it outright (0A000). The check's real need is "the data doesn't change while I tally it" — lock the referenced detail rows:

```ts
await client.query("begin");
// lock the owning detail rows, aggregate separately
await client.query("select id from payments where order_id = $1 for update", [orderId]);
const { rows } = await client.query(
  "select coalesce(sum(amount), 0) as total from payments where order_id = $1",
  [orderId],
);
await client.query("commit");
```

**③ exit inside finally swallows everything.** `process.exit()` terminates immediately: stdout buffers never flush, uncaught exceptions stop propagating. Exit-code discipline for check scripts:

```ts
try {
  await runChecks();
} finally {
  await client.end();            // cleanup still runs
}
process.exitCode = failures ? 1 : 0;   // natural exit — output and exceptions land
// never: finally { process.exit(1) }
```

<InfoBox variant="warning" title="Caveats">

The three tend to chain in one refactor: locking the aggregate (②) while exiting via finally (③) hides the first error behind 25P02 — fix the exit path first to see full errors, then fix the queries. 25P02 ("current transaction is aborted") is fallout from issuing queries after an abort, almost never the root cause.

</InfoBox>

Another silent trap in check scripts — psql reporting errors yet exiting 0 with empty output — lives in [psql reports errors but exits 0 — silent failures with empty output](/blog/psql-silent-error-exit-0).

## FAQ

### How do I fix 42P08 inconsistent types deduced for parameter?

Find every use site of the parameter and count the inferred types; splitting the uses into independent parameters (same value twice) is the smallest change. Explicit casts that unify the type also work, but splitting keeps semantics clear and won't mask future use-site conflicts.

### Why can't aggregate queries use FOR UPDATE?

FOR UPDATE locks rows and an aggregate result is not a row — Postgres rejects the combination with 0A000. What checks usually want is "the data stays frozen during the tally": lock the detail rows (or their owning rows) with FOR UPDATE, then run the aggregate in the same transaction.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
