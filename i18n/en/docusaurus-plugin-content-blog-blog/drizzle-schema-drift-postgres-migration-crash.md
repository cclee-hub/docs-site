---
title: "Postgres Migration Crashes on Fresh Rebuild? Schema Drift"
description: "A column exists in prod, but none of 90 migration files defines it — schema drift from drizzle-kit push. Fix: ADD COLUMN, then replay in dependency order."
date: 2026-11-28
tags: [Drizzle, PostgreSQL, Database Migration]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Why does my service crash after rebuilding the database from migration files?"
    a: "Schema drift: the column your app writes exists in production but is defined in none of the migration files, so a fresh rebuild creates the table without it and the first INSERT fails. Diff information_schema against your migrations, then ADD COLUMN IF NOT EXISTS to unblock the service."
  - q: "How do I fix a missing column after a fresh Postgres migration rebuild?"
    a: "Run ADD COLUMN IF NOT EXISTS plus SET NOT NULL to get the service back up — in this case that was enough for a clean start. The permanent fix is adding the column to the migration chain, and for multi-repo setups, replaying migrations in dependency order instead of per-repo numbering."
---

Ran into this while rebuilding a PostgreSQL database from migration files in a multi-service Drizzle ORM project — the service crashed on first startup with "column does not exist", while the very same column was alive and well in production. Recording the root cause and the fix.

## TL;DR

Schema drift: `ai_analysis_results.tenant_id` exists in production with NOT NULL, but across two repositories — 90 migration files in total — not a single one defines it. A fresh rebuild produces a database without the column; every migration referencing it fails and the service crashes on startup. Minimal fix: `ADD COLUMN` manually. Permanent fix: add the column back to the migration chain and apply the two interdependent repos in dependency order.

## Symptoms

The migration chain runs to completion without a fatal error, yet the rebuilt database lacks a column the service code writes — the service crashes on first startup. The full sequence:

1. Create an empty database, run both repos' migration files in file-number order;
2. Some statements fail with "column does not exist"; the rest of the chain completes;
3. The service starts, and its first write fails:

```sql
ERROR:  column "tenant_id" of relation "ai_analysis_results" does not exist
```

In other words: every migration ran, but the database schema and the migration files disagree — commonly known as schema drift.

The first instinct was to hunt for a missed definition. Going through all 90 SQL files (41 + 49 across the two repos), every `tenant_id` reference fell into one of three kinds: `SET NOT NULL`, creating an index, or `ADD COLUMN` on a **different table**. An `ADD COLUMN tenant_id` for `ai_analysis_results` itself: zero hits. Meanwhile, production's `information_schema.columns` showed the column — uuid, NOT NULL and all.

## Root Cause: Schema Drift — No Migration Ever Defined the Column

The drift most likely traces back to early use of `drizzle-kit push` against production: push compares the current schema and alters the database directly, **without generating migration records** — the most plausible explanation for a column that exists in production but appears nowhere in the migration chain. Later hand-written migrations took the drifted production schema as their baseline, baking "assume it exists" into statements without realizing it — 90 migration files turned the drift into official history.

Three real statements reference the column without ever defining it:

```sql
-- ai-dag/001_baseline.sql:343 creates ai_analysis_results — no tenant_id in the column list

-- ai-dag/007_ai_analysis_results_multitenancy.sql (2026-06-01): straight to SET NOT NULL
ALTER TABLE data_1688.ai_analysis_results ALTER COLUMN tenant_id SET NOT NULL;

-- ai-dag/011: an index directly on tenant_id
CREATE INDEX IF NOT EXISTS idx_ai_analysis_results_period
  ON data_1688.ai_analysis_results (shop_id, tenant_id, period_type, period_start);
```

The chain reaction on a fresh rebuild: 001 creates the table without the column → 007's `SET NOT NULL` fails on the missing column → 011's index fails for the same reason → the chain finishes, the column is still missing → the service crashes on first write.

### Single-Repo Sequential Application Always Fails: Cross-Repo Interleaved Dependencies

Worse than the missing column: both repos number their migration files independently, but dependencies cross between them. Three verified cases:

| Migration file | References | Actually created in |
|---------|-----------|---------|
| analytics/0002 | the `daily_shop_report` table | `ai-dag/001_baseline.sql:714` |
| ai-dag/002 | generated columns over Chinese-named columns `广告roi` and `老客占比` | `analytics/0011` renames exactly those columns to English (`支付金额` → `pay_amt` etc.) |
| ai-dag/007, 011 | `ai_analysis_results.tenant_id` | defined by zero of the 90 migration files |

The ordering deadlock: `analytics/0002` must run after `ai-dag/001`, while `ai-dag/002` must run before `analytics/0011` — running either repo start-to-finish in file order fails somewhere. The only viable path is multi-pass, failure-tolerant replay: roughly order the two repos by dependency, then loop "run a pass → record failures → next pass runs only the not-yet-succeeded files" until no file succeeds anew. Every failure has the same cause: a table or column the file depends on hasn't been created by the other repo's earlier file yet.

## Solution: Detect Drift, Patch the Column, Replay in Dependency Order

The minimal repair path is three steps: detect the drift → patch the column to stop the bleeding → add the column back to the migration chain for a permanent fix.

**Step 1: detect the drift.** Compare the production column list against the migration files:

```sql
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'data_1688' AND table_name = 'ai_analysis_results'
ORDER BY ordinal_position;
```

Then `grep -rn "ADD COLUMN" migrations/` and check column by column: present in production, absent from the migration chain — that's a drifted column.

**Step 2: patch the column so the service starts.**

```sql
ALTER TABLE data_1688.ai_analysis_results
  ADD COLUMN IF NOT EXISTS tenant_id uuid;
ALTER TABLE data_1688.ai_analysis_results
  ALTER COLUMN tenant_id SET NOT NULL;
```

After the patch and a migration replay, the service starts normally. This is a stopgap — the migration chain still lacks the column's official record.

**Step 3: the permanent fix — add the column back to the migration chain.** Add a migration with `ADD COLUMN IF NOT EXISTS` right after the table-creating migration (the baseline in this case), so a fresh rebuild produces the complete schema. Before writing it, confirm which repo owns this table's DDL — don't patch the wrong repo. To be honest: as of this writing, that step is still a pending TODO in our repos — production runs on "the column is already there", and fresh rebuilds rely on the manual flow of steps one and two.

## Warning

<InfoBox variant="warning" title="Warning">

The convenience of `drizzle-kit push` is a hidden liability: push alters the database directly without generating migration records — zero errors at drift time, the bill arrives at the next fresh rebuild. Two habits worth normalizing: schema changes always go through generate/migrate, keeping push for local experiments; statements referencing a column (`SET NOT NULL`, index creation) start with `ADD COLUMN IF NOT EXISTS`, making "assume it exists" an explicit dependency. Silent failures in Drizzle migration chains go beyond drift — see [drizzle-kit migrate exits 0 but tables are missing? Journal desync and ownership debugging](/blog/drizzle-kit-migrate-silent-skip) and [Migrations reported applied but never executed? Journal watermark and missed registration](/blog/drizzle-journal-future-timestamp-silent-skip).

</InfoBox>

## FAQ

### Why does my service crash after rebuilding the database from migration files?

Schema drift: the column your app writes exists in production but is defined in none of the migration files, so a fresh rebuild creates the table without it and the first INSERT fails. Diff `information_schema.columns` against your migrations, then `ADD COLUMN IF NOT EXISTS` to unblock the service.

### How do I fix a missing column after a fresh Postgres migration rebuild?

Run `ADD COLUMN IF NOT EXISTS` plus `SET NOT NULL` to get the service back up — in this case that was enough for a clean start. The permanent fix is adding the column to the migration chain, and for multi-repo setups, replaying migrations in dependency order instead of per-repo numbering.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
