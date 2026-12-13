---
title: "Drizzle check constraint drops column? Use camelCase keys"
description: "drizzle-kit generate silently drops CHECK column names, so Postgres fails with 42601. Use camelCase property names in check(), then review the generated SQL."
date: 2026-12-13
tags: [Drizzle, PostgreSQL, TypeScript]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "How do I add a check constraint in Drizzle ORM?"
    a: "In the pgTable third-argument callback, return check('name', sql`...`) and reference the column by its TS property name — t.msgType, not t.msg_type. In drizzle-orm 0.45.4 the callback keys come from the columns object, so a snake_case database name resolves to undefined and is silently dropped from the generated SQL. Review the generated SQL after every drizzle-kit generate."
  - q: "Why does my Drizzle check constraint fail with a syntax error in Postgres?"
    a: "drizzle-kit generate loads the schema through esbuild without type checking, so its ✓ says nothing about SQL correctness; the broken CHECK fails in PostgreSQL with SQLSTATE 42601. Run tsc first — here TS2551 points straight at the typo with 'Did you mean msgType?' — then fix the schema and regenerate instead of hand-editing the migration file."
---

While adding a CHECK constraint to a status table, `drizzle-kit generate` exited cleanly and produced the migration file — with no column name inside the constraint. The error only surfaced when the migration hit PostgreSQL.

This happened in a multi-tenant web service built with Node.js + Express + Drizzle ORM + PostgreSQL. The defect sits in Drizzle's schema callback and drizzle-kit's loading pipeline, not in the application layer.

<!-- Source placeholder: product docs page to be linked here (solution/verification section) once published -->

## TL;DR

Inside `check()`, reference columns by their TS property names (`t.msgType`). Writing the database column name (`t.msg_type`) resolves to `undefined` at runtime, and drizzle-orm 0.45.4's sql template serializes `undefined` into an empty string — the column name silently disappears, `drizzle-kit generate` still exits with ✓, and only the migration run fails. The fix has two main lines: camelCase property names in check(), and reviewing the generated SQL after every generate — a tsc run at editing time also catches the typo early as TS2551.

## The symptom: generate passes, migrate throws a syntax error

The pitfall shows two faces: the generate stage looks completely healthy, and PostgreSQL only reports `syntax error at or near "in"` (SQLSTATE 42601) when the migration runs.

The schema adds a value-range constraint on a message-type field. The TS property is `msgType`; the database column is `msg_type`:

```ts
import { sql } from 'drizzle-orm';
import { check, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core';

export const messages = pgTable(
  'messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    msgType: text('msg_type').notNull(),
    attempts: integer('attempts').notNull().default(0),
  },
  (t) => [
    // ❌ t.msg_type does not exist; should be t.msgType
    check('ck_messages_type', sql`${t.msg_type} in ('accepted', 'ready')`),
  ],
);
```

`drizzle-kit generate` finishes normally:

```text
1 tables
messages 3 columns 0 indexes 0 fks

[✓] Your SQL migration file ➜ 0000_xxx.sql
```

Inside the generated migration, the CHECK constraint has lost its column name — only the `in` list remains:

```sql
CREATE TABLE "messages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "msg_type" text NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  CONSTRAINT "ck_messages_type" CHECK ( in ('accepted', 'ready'))
);
```

PostgreSQL fails when the migration runs:

```text
syntax error at or near "in" (SQLSTATE 42601)
```

One root cause, three visible shapes: the generated SQL has `CHECK (` followed directly by `in`; tsc reports TS2551 if it runs; the migration fails with 42601. The shapes live in three different stages — generate, editor, database — and only the last one surfaced at the time; the first two were skipped behind the "everything is green" illusion.

## Root cause: check()'s t uses TS property names, not database column names

The `t` parameter in `pgTable`'s third-argument callback is keyed by the TS property names of the columns object (`msgType`, `attempts`) — it has no `msg_type` database names. A typo resolves to `undefined` without any error.

### Why everything stayed green: two checkpoints both missed it

The first checkpoint is generate's own loader. drizzle-kit loads the schema file through esbuild — transpilation only, no type checking — so `t.msg_type` runs as `undefined` without complaint.

The second sits inside drizzle-orm's sql template. In 0.45.4, a `undefined` template chunk is serialized to an empty SQL string and an empty params array — no error, no warning. That is exactly where the column name disappears, and why the broken SQL reads `CHECK ( in ('accepted', 'ready'))`: the column position becomes an empty string while the string literals after `in` are inlined as usual.

### TypeScript actually catches it — generate just bypasses it

Running tsc on the same file surfaces the typo immediately:

```text
error TS2551: Property 'msg_type' does not exist on type '{ ... }'.
Did you mean 'msgType'?
```

So an editor-stage line of defense does exist — but it only fires if you actually run tsc, and drizzle-kit's generate has its own loading path that never passes through it. The ✓ from generate only means the migration file was written; it says nothing about type correctness. That is the core of this silent interception chain.

## Fix: camelCase property names + review the generated SQL

The fix is a one-line change — reference columns by their TS property names in the check expression:

```ts
(t) => [
  // ✅ camelCase property names
  check('ck_messages_type', sql`${t.msgType} in ('accepted', 'ready')`),
],
```

Three habits go with it:

1. Use TS property names for every column reference in `check()`, `unique().on()`, and `index().on()`. The callback's keys always come from the columns object — one rule for all three
2. After every generate, open the generated SQL file and check that constraint expressions still contain their column names. This exact defect was caught by such a review — the broken SQL was already sitting in the migration file before migrate complained
3. Run tsc before committing. The `Did you mean 'msgType'?` hint in TS2551 is precise enough to expose the typo at editing time

### The detour: fixing the SQL first, the schema later

When the broken SQL landed in the migration file, the actual fix went in two steps: hand-patch the generated CHECK to restore the column name so the migration could run, then clean up the typo in schema.ts in a later commit. In hindsight that order is backwards — patching the SQL without fixing the schema means the next generate produces the same broken output. Fix the schema first, regenerate, and treat hand-editing generated files as a stopgap.

### Verification: a minimal repro

A minimal repro on the same versions (drizzle-orm 0.45.4, drizzle-kit 0.31.11, TypeScript 5.9.3) replayed all three stages: the same broken line, tsc reporting TS2551; `drizzle-kit generate` exiting 0 with `CHECK ( in (...))` in its output; the broken statement rejected by PostgreSQL with 42601. Every stage matched the original incident word for word.

<!-- Source placeholder: product link and one-line business value to be added here once the product docs page exists -->

## Notes

Column references outside constraint definitions follow the same property-name rule — three cases cover the neighboring ground:

<InfoBox variant="warning" title="Notes">

- The same property-name rule covers `unique().on()` and `index().on()` — the callback keys come from TS property names there too, and typos fail just as silently
- Every column reference inside a sql template follows this rule: expression indexes, partial index `where` clauses, and similar spots
- The ✓ from generate only means the file was written, not that the SQL is executable — a human pass over the migration file before committing is worth it

</InfoBox>

The same silent serialization shows up outside constraint definitions. A previous post, [UPSERT writes all zeros? Mixing parameterized values and SQL expressions in Drizzle's sql template](/blog/2026/05/18/drizzle-raw-sql-expression-as-parameter), covers another silent behavior at the same layer of the sql template.

## FAQ

### How do I add a check constraint in Drizzle ORM?

In the pgTable third-argument callback, return check('name', sql`...`) and reference the column by its TS property name — t.msgType, not t.msg_type. In drizzle-orm 0.45.4 the callback keys come from the columns object, so a snake_case database name resolves to undefined and is silently dropped from the generated SQL. Review the generated SQL after every drizzle-kit generate.

### Why does my Drizzle check constraint fail with a syntax error in Postgres?

drizzle-kit generate loads the schema through esbuild without type checking, so its ✓ says nothing about SQL correctness; the broken CHECK fails in PostgreSQL with SQLSTATE 42601. Run tsc first — here TS2551 points straight at the typo with 'Did you mean msgType?' — then fix the schema and regenerate instead of hand-editing the migration file.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
