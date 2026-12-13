---
title: "psql Fails Silently With Exit Code 0? Add ON_ERROR_STOP"
description: "A psql statement error writes to stderr, exits 0, and prints nothing to stdout — pipelines treat the failure as an empty result. Add -v ON_ERROR_STOP=1."
date: 2026-12-09
tags: [PostgreSQL, psql, DevOps]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Why does psql exit 0 even when a query fails?"
    a: "By default psql keeps executing after a statement error and its final exit code only reflects connection-level failures, not statement errors — the failed statement's message goes to stderr while stdout stays empty. Adding -v ON_ERROR_STOP=1 makes psql abort and exit 3 on the first statement error."
  - q: "How do I stop a psql script on the first error?"
    a: "Pass -v ON_ERROR_STOP=1 (or run with the ON_ERROR_STOP variable set). Verified against a bad ORDER BY clause: default mode exited 0 with empty output, ON_ERROR_STOP exited 3 and surfaced the error."
---

A reconciliation script queries Postgres through psql over SSH inside Docker. One statement had a bad `ORDER BY 1,2`. The script kept running — because psql exited **0**, printed nothing to stdout, and the downstream code happily parsed an empty result set.

Hit while operating the backup pipeline of [CCLee Server Sentinel](/docs/server-sentinel) — managed monitoring and backup assurance for Linux servers.

## TL;DR

Without `ON_ERROR_STOP`, a statement error in psql goes to stderr, leaves stdout empty, and the final exit code is still 0. Scripts checking `rc != 0` see success; scripts parsing stdout see "no rows". Fix: add `-v ON_ERROR_STOP=1` to every psql invocation that feeds a pipeline.

## The Symptom

The failure shape is triple-silent:

- stderr carries the real error: `ORDER BY position 2 is not in select list`
- stdout is empty — indistinguishable from "query returned no rows"
- exit code is **0** — `set -e` and `|| exit` guards never trigger

Downstream, the empty output hits a KeyError or an empty-set branch, and the script fails far from the actual error — or worse, "succeeds" with wrong data.

## Root Cause: Default Error Handling Only Reports Connection Failures

psql's default behavior on a statement error is to report it and **continue**: the error is written to stderr, execution moves to the next statement, and the session ends normally with exit 0. The exit code contract without `ON_ERROR_STOP` only covers connection-level failures (can't connect, killed session) — a failed statement never changes it.

So both common checks are blind:

- `if [ $? -ne 0 ]` → sees 0, passes
- parsing stdout → sees empty, assumes no data

## Fix: -v ON_ERROR_STOP=1

```bash
cat check.sql | ssh db-host \
  "docker exec -i <pg-container> psql -U postgres -d mydb -v ON_ERROR_STOP=1 -t -A"
```

With `ON_ERROR_STOP=1`, psql aborts at the first statement error and exits with code 3. The stderr message is no longer buried mid-stream, stdout stays empty only when the query genuinely returns nothing, and the exit code finally distinguishes "failed statement" from "empty result".

### Verification: same script, both modes

Replaying the failing `ORDER BY 1,2` statement: default mode → exit 0, empty stdout, error only on stderr; `ON_ERROR_STOP=1` → exit 3, error surfaced. Same input, opposite failure semantics.

<InfoBox variant="warning" title="Note">

The dangerous variant is a multi-statement file where an early statement fails and later ones "succeed": with default settings you get a partial execution that looks complete. Treat every psql call in a pipeline as unverified until it runs with `ON_ERROR_STOP=1` — including calls inside long-lived maintenance scripts written before this rule.

</InfoBox>

## FAQ

### Why does psql exit 0 even when a query fails?

By default psql keeps executing after a statement error and its final exit code only reflects connection-level failures, not statement errors — the failed statement's message goes to stderr while stdout stays empty. Adding -v ON_ERROR_STOP=1 makes psql abort and exit 3 on the first statement error.

### How do I stop a psql script on the first error?

Pass -v ON_ERROR_STOP=1 (or run with the ON_ERROR_STOP variable set). Verified against a bad ORDER BY clause: default mode exited 0 with empty output, ON_ERROR_STOP exited 3 and surfaced the error.

Two more "errors you cannot see" traps on this blog: [node-postgres check script fails? 42P08, FOR UPDATE, exit](/blog/node-pg-script-three-pitfalls) — process.exit() in finally truncates output and the exit code lies the same way — and [ssh remote psql syntax error? Quotes are lost in reassembly](/blog/ssh-remote-psql-quote-loss) for the piping-quotes variant.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
