---
title: "Drizzle db.execute Returns Strings, Not Dates? Fix It in SQL"
description: "In drizzle-orm 0.45 node-postgres, db.execute() returns timestamptz as raw strings — date parsers are swapped for pass-through. Compare dates in SQL instead."
date: 2026-12-13
tags: [Drizzle, PostgreSQL, Node.js]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Why does drizzle return timestamps as strings instead of Date objects?"
    a: "In drizzle-orm 0.45.4, the node-postgres session installs identity type parsers for TIMESTAMPTZ (OID 1184), TIMESTAMP (1114) and DATE (1082), so raw strings pass through the driver untouched. Only schema-mapped columns go back through mapFromDriverValue, which converts the string to a Date. db.execute has no column mapping — you always get strings, and a TypeScript as-cast cannot change runtime values."
  - q: "How do I fix 'getTime is not a function' on a drizzle timestamp field?"
    a: "Move the comparison into SQL: a boolean expression such as (created_at >= now() - interval '7 days') returns a ready-made boolean column. We shipped this in a production listing endpoint and it went back to 200, with assertions on both sides of the 7-day boundary passing. Avoid bare new Date(string) in TS — that format carries microsecond precision and a +00 offset, handled only by V8's lenient parsing."
  - q: "Can I restore Date parsing globally in pg?"
    a: "Possible but not recommended. A global setTypeParser is process-wide; drizzle's timestamp column mapper expects strings and passes an incoming Date through untouched, so schema queries look unchanged while the conversion responsibility silently moves to your patch. Comparing dates in SQL touches no layer's behavior contract."
---

After adding `created_at` to a listing endpoint's SELECT — planning to compute "listed within 7 days" in TypeScript — the endpoint went straight to a 500, with no recognizable JSON in the response body.

## TL;DR

- The node-postgres session in drizzle-orm 0.45.4 attaches a custom set of type parsers to every query: timestamptz, timestamp, date, interval and their array types are all passed through untouched. From `db.execute`, a time field is a string (like `2026-12-10 18:51:18.373086+00`), and `.getTime()` throws a `TypeError` — the endpoint 500s.
- Fix: write the date comparison as a SQL boolean column, `(p.created_at >= now() - interval '7 days') AS is_new`. The comparison happens inside PostgreSQL; the application receives only the boolean result.
- The same SQL returns a `Date` through a direct pg Client connection and a string through `db.execute` — the return type depends on the entry point. Your SQL is not wrong.

## Symptom: a 500 with no JSON in the response

A time field from `db.execute` is a string; calling `.getTime()` on it throws `getTime is not a function` and takes the whole endpoint down with a 500. The first approach was the obvious one — add `created_at` to the SELECT and compute the difference in TS:

```ts
import { sql } from 'drizzle-orm';
import { db } from './db';

const rows = (await db.execute(sql`
  SELECT p.id, p.name, p.created_at
  FROM products p
  WHERE p.listed = true
`)).rows as { id: string; name: string; created_at: Date }[];

for (const r of rows) {
  const isNew = Date.now() - r.created_at.getTime() < 7 * 24 * 3600 * 1000; // throws here
}
```

The `as` cast declares `Date`, and the compiler takes it at face value; at runtime `r.created_at` is a string, and the first loop iteration throws `getTime is not a function`. Express 5's error handling turns the exception into a 500 with no readable JSON — the client just sees the request fail.

The first suspicion was a broken SQL statement. Running the same statement through a direct pg Client connection: same column, returns a `Date`. Same database, same statement — the return type depends on the entry point. The direction shifted from "check the SQL" to "what is the db layer doing".

## Root cause: drizzle swaps the date parsers for pass-through at the query layer

The node-postgres session (`NodePgPreparedQuery`) builds every query with its own `types.getTypeParser`: TIMESTAMPTZ (OID 1184), TIMESTAMP (1114), DATE (1082), INTERVAL (1187), the timestamp array types (1115/1185/1182) and numeric arrays (1231) all hit the same branch — return `(val) => val`, passing the raw string through (drizzle-orm 0.45.4 source, `node-postgres/session.cjs`). pg-types' default parsers never participate at this layer; `Date` is intercepted at the driver's entrance.

What each entry point actually does:

| Entry point | Time column parsing | Return type |
|---|---|---|
| Direct pg (raw Client/Pool query) | pg-types default parsers | `Date` |
| `db.select()` (schema column mapping) | string passes through, column mapper converts back | `Date` |
| `db.execute` (raw SQL, no mapping) | string passes through | string |

The string is drizzle's intermediate representation. Its own timestamp column mapper, `mapFromDriverValue`, is designed around "the driver gives me a string": it calls `new Date(...)` only when `typeof value === "string"`, and returns an incoming `Date` untouched (`pg-core/columns/timestamp.cjs`, 0.45.4). `db.select()` completes that mapping and therefore yields a `Date`; `db.execute` has no column mapping at all, so the intermediate representation leaks straight to the caller. That also explains the two-entry-point inconsistency from the debugging session: a direct pg connection uses the default parsers, while `db.execute` uses pass-through. TypeScript cannot help on this road — the compiler believes whatever the `as` cast claims, and the runtime does not re-check.

Another common suspect when a time field "turns into a string" is the timezone or a serialization layer (JSON.stringify, response interceptors). Neither applies here: the value is already a string at the moment the driver returns it.

## Solution: write the date comparison as a SQL boolean column

Let the comparison finish inside PostgreSQL and return the boolean as a plain column, so the application never touches a time type conversion:

```ts
import { sql } from 'drizzle-orm';
import { db } from './db';

const products = (await db.execute(sql`
  SELECT p.id, p.name,
         (p.created_at >= now() - interval '7 days') AS is_new
  FROM products p
  WHERE p.listed = true
  ORDER BY p.sort_order
`)).rows as { id: string; name: string; is_new: boolean }[];

// is_new is already a boolean, use it directly
```

The comparison runs inside PG, `interval '7 days'` is interpreted by the database, and the string-versus-`Date` question is bypassed entirely; when the threshold changes, one SQL line moves with it. This exact pattern shipped to production: the endpoint returned 200 again, with assertions on both sides of the boundary — flagged within 7 days, unflagged past 8 — passing. Same judgment, a result column of a known type.

If you genuinely need the time value itself in TS (say, to display the exact listing time), have PG produce the target format directly: `to_char(p.created_at, 'YYYY-MM-DD HH24:MI:SS')` or `p.created_at::text`. That gives you a string by contract, not a string claiming to be a `Date`.

<InfoBox variant="warning" title="Watch out">

- The pass-through list is not limited to time scalars: numeric arrays (OID 1231) and timestamp/timestamptz/date arrays (1115/1185/1182) come back raw too — mind this when aggregating time columns with `array_agg`.
- `ORDER BY p.created_at` is unaffected: sorting happens inside PostgreSQL and does not care about the return type.
- These findings are verified against the drizzle-orm 0.45.4 source. Other drivers override parsers as well (neon-http visibly calls `setTypeParser` in its source), but they were not tested version by version. After upgrading drizzle, run a `SELECT now()` first to confirm the return type before touching date logic.

</InfoBox>

This is one of drizzle's family of "undocumented, silently different" behaviors. If you are also seeing drizzle report [success while running nothing](/blog/drizzle-journal-future-timestamp-silent-skip) on the migration side, that is another silent trap from the same family: a journal watermark holding migrations back.

## Why not restore Date parsing globally

Registering a global `types.setTypeParser` on pg to bring `Date` back makes `db.execute` feel familiar again — and changes the behavioral foundation of every query at once. A global parser is process-wide: drizzle's column mapper is designed around string input, so an incoming `Date` hits the pass-through branch — schema queries look unchanged, while the conversion responsibility has quietly moved from drizzle's internals to your patch, and any future mapper adjustment on drizzle's side becomes invisible to it. Doing the date math in SQL touches no layer's behavior contract: both the `db.execute` and `db.select()` roads stay as they were.

## FAQ

### Why does drizzle return timestamps as strings instead of Date objects?

In drizzle-orm 0.45.4, the node-postgres session installs identity type parsers for TIMESTAMPTZ (OID 1184), TIMESTAMP (1114) and DATE (1082), so raw strings pass through the driver untouched. Only schema-mapped columns go back through `mapFromDriverValue`, which converts the string to a `Date`. `db.execute` has no column mapping — you always get strings, and a TypeScript `as` cast cannot change runtime values.

### How do I fix 'getTime is not a function' on a drizzle timestamp field?

Move the comparison into SQL: a boolean expression such as `(created_at >= now() - interval '7 days')` returns a ready-made boolean column. We shipped this in a production listing endpoint and it went back to 200, with assertions on both sides of the 7-day boundary passing. If you must convert in TS, do not use a bare `new Date(string)` — that format carries microsecond precision and a `+00` offset, handled only by V8's lenient parsing, which is outside the spec and not portable across runtimes.

### Can I restore Date parsing globally in pg?

Possible but not recommended. A global `setTypeParser` is process-wide; drizzle's timestamp column mapper expects strings and passes an incoming `Date` through untouched, so schema queries look unchanged while the conversion responsibility silently moves to your patch. Comparing dates in SQL touches no layer's behavior contract.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
