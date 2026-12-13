---
title: "Drizzle migration fails with 42830? UNIQUE ordered after FK"
description: "drizzle-kit orders a new UNIQUE pivot ALTER after referencing FKs — Postgres 42830, migrate silent exit 1. Reorder and surface errors via the migrator API."
date: 2026-12-13
tags: [Drizzle, PostgreSQL, Node.js]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Why does drizzle-kit migrate fail silently?"
    a: "The CLI's progress spinner swallows stderr, so the real error never prints and you only get exit code 1. Run the same migrations through drizzle-orm's node-postgres/migrator API — the exception surfaces verbatim — then fix the underlying issue."
  - q: "How do I fix 42830 no unique constraint matching given keys?"
    a: "Check statement order inside the migration file first: the UNIQUE pivot target an FK references must be created before the FK, and drizzle-kit tends to append new UNIQUE ALTERs to the end of the file. Move the UNIQUE statement ahead of the first FK and re-apply."
---

In a Node.js + PostgreSQL service, adding a composite UNIQUE constraint (as the pivot target for a foreign key) produced a migration that failed on apply with Postgres `42830 there is no unique constraint matching given keys` — and the migrate command failed **silently**, exit 1 with no error output.

## TL;DR

Two independent defects stack: ① drizzle-kit generates the "add UNIQUE pivot target" ALTER at the **end** of the migration file while FKs created earlier in the same file reference it — the FK executes before its target exists, hence 42830; ② drizzle-kit's migrate swallows failures (the spinner eats stderr), leaving only an exit code. Fix: hand-reorder the SQL so the UNIQUE ALTER precedes the first FK, and run migrations through drizzle-orm's `node-postgres/migrator` API to surface the real error.

## Symptoms

The generated migration's statement order (simplified):

```sql
-- drizzle-kit output: FK first, UNIQUE pivot target appended last
ALTER TABLE child ADD CONSTRAINT fk_child_parent
  FOREIGN KEY (parent_id, tenant_id) REFERENCES parent (id, tenant_id);  -- ① references target
ALTER TABLE parent ADD CONSTRAINT uq_parent UNIQUE (id, tenant_id);       -- ② created after
```

Two symptoms together:

1. Postgres reports `42830 there is no unique constraint matching given keys` — the FK runs while its target does not exist yet
2. `drizzle-kit migrate` prints nothing and exits 1 — the spinner swallowed stderr

Detour: Postgres version and permissions were the first suspects, and the 42830 docs got a long read — until I gave up on drizzle-kit and ran the same migration through the migrator API, which surfaced the real error and led me back to the end of the generated file.

## Root cause: 42830 comes from statement ordering plus a swallowed error stream

When generating migrations, drizzle-kit places "append UNIQUE to existing table" ALTERs at the end of the file, ahead of nothing and behind the FK statements created in the same batch. Postgres executes statements in order, so at FK time the pivot target does not exist — 42830 is the database behaving correctly; the generator's ordering is the defect.

The second defect doubles the debugging cost: real errors disappear into the spinner. Any "migration failed silently" investigation should start by switching tools to get the error text.

## Fix

1. Reorder the migration by hand — the UNIQUE pivot target moves **before the first FK** that references it:

```sql
ALTER TABLE parent ADD CONSTRAINT uq_parent UNIQUE (id, tenant_id);
ALTER TABLE child ADD CONSTRAINT fk_child_parent
  FOREIGN KEY (parent_id, tenant_id) REFERENCES parent (id, tenant_id);
```

2. Run migrations through the migrator API so errors surface (also fits CI):

```ts
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";

const db = drizzle(process.env.DATABASE_URL!, { max: 1 });
await migrate(db, { migrationsFolder: "./drizzle" });
// the real error throws here verbatim, no spinner in between
```

3. Prevention: after every `db:generate`, review the generated SQL's statement order — check whether the **last lines** contain a new constraint referenced by earlier FKs; move it up manually when it does.

<InfoBox variant="warning" title="Caveats">

"A composite unique target must exist before an FK referencing it" is a hard Postgres rule every migration tool must respect; the drizzle-kit defect only fires when the FK and its pivot target land in the same file in that unlucky order — single isolated changes never trigger it. 42830 also has a second common source: column lists that don't exactly match the target constraint. Check both.

</InfoBox>

Other silent drizzle migration traps on this blog: [drizzle-kit migrate: table missing — journal skips silently](/blog/drizzle-kit-migrate-silent-skip) and [PostgreSQL ON CONFLICT reports there is no unique constraint](/blog/2026/07/04/postgresql-on-conflict-unique-constraint).

## FAQ

### Why does drizzle-kit migrate fail silently?

The interactive spinner consumes stderr, so real errors never print — only exit code 1 remains. Run the same migrations folder through `drizzle-orm/node-postgres/migrator`; the exception surfaces verbatim. Get the error text first, then fix at the drizzle-kit level.

### How do I fix 42830 no unique constraint matching given keys?

Two checks: statement order inside the migration (is the FK's composite UNIQUE target created after the FK? drizzle-kit appends new pivot targets at the end), and column-list mismatch between the FK's reference columns and the target constraint. Moving the UNIQUE statement ahead of the FK resolves the ordering case.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
