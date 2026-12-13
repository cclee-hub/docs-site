---
title: "Airflow Tests Pass but Production Fails? Three Blind Spots"
description: "Airflow tests pass but production fails? Three test doubles skip the layer that breaks: XCom serialization, PG identifier folding, psycopg2 % placeholders."
date: 2026-12-13
tags: [Airflow, pandas, PostgreSQL, Unit Testing]
authors: [cclee]
image: "/images/blog/airflow-tests-green-prod-fails-architecture-en.webp"
schema: FAQPage
faqs:
  - q: "Why does psycopg2 raise IndexError: tuple index out of range on a LIKE query?"
    a: "With parameters bound, psycopg2 parses every % in the SQL text as a placeholder. The literal % in LIKE 'rv:%' becomes a second placeholder against 1 real parameter, so execute() fails on the spot. Escape it as %%. Note psycopg2 only parses % when parameters are passed."
  - q: "Why do tests stay green while the production DAG run fails?"
    a: "Each test leaned on a double that skipped the layer that broke: offline replay bypasses XCom serialization, fixture column shapes bypass PostgreSQL identifier folding, a stub cursor bypasses psycopg2 parameter binding. We hit all three in two weeks — Nov 27, Nov 29, and Dec 9, 2026, the third failing 5 days straight."
  - q: "How do I keep pandas Timestamp out of XCom?"
    a: "Cast at the SQL boundary: emit time columns with ::date (or to_char) so the DataFrame only carries date strings. pd.Timestamp cannot pass XCom's JSON serializer — the same serializer rejects NaN through json.dumps(allow_nan=False)."
---

In an Airflow-orchestrated e-commerce analytics pipeline, the same incident played out three times in two weeks: tests and offline replays all green, production failing on first contact.

Ran into all three while building [AI Operations](/docs/ai-analytics) — intelligent analysis powered by large language models, where Airflow DAGs pull data from SQL, process it with pandas, and hand results to an LLM for reporting.

## TL;DR

Three incidents, three test doubles: the offline replay never touches XCom serialization, the unit-test fixture's column shapes never pass through PostgreSQL identifier folding, and the stub cursor never goes through psycopg2's % placeholder parsing — the layer each double skips is exactly the layer that broke in production.

The fixes pair up: emit time columns as `::date` in SQL, lock column names to lowercase and run regression against real production shapes, escape literal % as `%%` — plus one discipline: watch a real bound execution on the first day a new query path ships.

## Three incidents, one script

Three failures in two weeks, each with a different error, all with the same script: the tests exercised a double, and production was the first run against the real path.

```text
2026-11-27  New query template ships; production runs fail for both shops
            TypeError: cannot serialize object of type pandas.Timestamp
2026-11-29  The product-level section vanishes from the report page —
            no error anywhere, tests green
2026-12-09  The daily backfill DAG starts failing every scheduled run;
            5 days until diagnosis
            IndexError: tuple index out of range
```

Three modules, three failure modes: an instant TypeError, silent content loss, and a scheduling failure repeating for five days. On the test side, though, the result was identical — all green.

## Case 1: a timestamp column in the SQL output crashes xcom_push

pandas Timestamp is not a JSON type, so XCom serialization throws the moment you push — one datetime column in a SQL output is enough to break the downstream task.

The new template had a query unioning two subqueries: one emitted a `date` column, the other a `timestamp`. PostgreSQL resolves a date ⊕ timestamp UNION to timestamp. That timestamp flows into pandas, and after `to_dict('records')` every row carries a `pd.Timestamp` object:

```python
import pandas as pd

df = pd.read_sql(sql, conn)          # time column read as pd.Timestamp
records = df.to_dict("records")      # Timestamp sneaks into the result
ti.xcom_push(key="result", value=records)
# TypeError: cannot serialize object of type pandas.Timestamp
```

On shipping day, production runs for both shops died on the `xcom_push` line. Tests stayed green for two reasons:

1. Every existing query emitted `date` / `text` / `numeric` — `date` passes XCom's JSON serializer just fine; this was the first template with a datetime output.
2. The offline replay script never touches XCom — that serialization layer does not exist in the test path.

The fix lives in SQL, a single cast:

```sql
SELECT mem_time::date FROM pause_memory   -- emit time points as date
```

The processor keeps its `str()[:10]` slice — zero semantic change. XCom's type requirements don't stop here — pandas NaN tripped the same spot before: [Airflow XCom throws 'Out of range float values are not JSON compliant'? Blame pandas NaN](/blog/airflow-xcom-nan-not-json-compliant).

## Case 2: unquoted identifiers folded to lowercase by PostgreSQL

PostgreSQL folds ASCII uppercase in unquoted identifiers to lowercase — write 商品ID in SQL, and the returned column name is 商品id. A case mismatch means a KeyError, and when an except swallows it, there is no error at all.

The query aliased the column without quotes:

```sql
SELECT a.商品ID FROM order_detail a;    -- unquoted
-- actual returned column name: 商品id (ID folded; CJK unaffected)

SELECT a."商品ID" FROM order_detail a;  -- double quotes preserve the shape
```

The processor read it uppercase:

```python
df["商品ID"]   # KeyError — the actual column is lowercase 商品id
```

What escalated the incident was the fallback: an except around the column-reading function swallowed the KeyError and switched to a fallback-text branch. Production didn't crash — the report page just lost its product-level analysis and decision sections, silently. Silent loss is harder to spot than a crash.

Tests stayed green for traceable reasons: the fixture used the uppercase shape, matching what the processor reads; the new test only asserted the SQL string contained the column name and never ran the reading function.

The fix has two steps: read columns lowercase against a column contract, and write ASCII-containing aliases lowercase in SQL so one column never has two shapes. Then add a regression test running against the real production column shape:

```python
def test_reads_lowercase_columns():
    # column shape matches production: lowercase
    df = pd.DataFrame({"商品id": ["2026-12-01", "2026-12-02"]})
    rows = read_buyer_weeks(df)   # uppercase reads fail right here with KeyError
```

## Case 3: a literal % parsed as a placeholder by psycopg2

During parameterized execution, psycopg2 treats every % in the SQL text as a placeholder — the one literal % in `LIKE 'rv:%'` outnumbers the real parameters, and execute throws `IndexError: tuple index out of range`.

The daily backfill DAG ran a parameterized query with a prefix filter:

```python
cur.execute(
    "SELECT * FROM effect_rows WHERE key LIKE 'rv:%'",
    (run_id,),                      # 1 parameter
)
# psycopg2 reads the % in 'rv:%' as a 2nd placeholder → 2 placeholders, 1 param
# IndexError: tuple index out of range
```

Two layers of confusion here. First, the history illusion: the path shipped on Nov 29, yet runs from Dec 2 through Dec 8 stayed green — easy to read as "it suddenly broke". In reality, no rows had passed the finalization gate into that path until Dec 9; the first real execution was the failure. "Green before" meant "never executed", not "healthy".

Second, the duration decoy: the task died in seconds, yet run duration read about 304 seconds — not a slow query, just the 5-minute retry_delay padding the clock. Check retry config before blaming the query.

Tests were green for the same structural reason: a stub cursor never parses placeholders, and offline replay never touches psycopg2's real parameter binding.

The fix: escape the literal %, and lock the escape in with a static assertion:

```python
cur.execute(
    "SELECT * FROM effect_rows WHERE key LIKE 'rv:%%'",   # %% is the literal %
    (run_id,),
)

def test_rv_sql_escapes_literal_percent():
    assert "LIKE 'rv:%%'" in RV_EXISTING_SQL   # prevents silent regression
```

Diagnosed on Dec 13: verified read-only inside the container with a real uuid, then cleared and re-ran the five failed runs from Dec 9 through Dec 13 — all recovered, pandas objects landing as expected. The parameterization boundary has an opposite face too: Drizzle passing SQL expressions as parameters silently wrote default values — [UPSERT writes all zeros? Drizzle sql template mixing parameterized values with SQL expressions](/blog/2026/05/18/drizzle-raw-sql-expression-as-parameter). Opposite directions, same essence: someone must own which side of the boundary is SQL and which is data.

## Why do tests stay green while the production DAG run fails?

The three cases share one root cause: every test leaned on a double, and the layer the double skipped was exactly the layer that broke in production.

![Three test doubles, each bypassing a real production layer](/images/blog/airflow-tests-green-prod-fails-architecture-en.webp)

Offline replay skips XCom serialization, fixture column shapes skip PostgreSQL identifier folding, a stub cursor skips psycopg2 placeholder parsing. Doubles exist to isolate external dependencies — but when the isolated thing is the production binding behavior itself, the test verifies a world that does not exist.

So the standard for trusting a test is simple: whatever the double skips, another test must cover — real serialization, real column shapes, real binding, at least once each.

## Guard tests: cover the layer the double skips

Three disciplines, one per case — the first two already live as regression tests and static assertions, the third as a convention:

1. **Output-type guard**: no timestamp/timestamptz in new SQL outputs; emit time points as `::date` or `to_char`. For extra rigor, run one real JSON-serialization assertion on template output so the skipped serialization layer gets covered too.
2. **Column-name guard**: processors read lowercase column names; SQL aliases containing ASCII letters are written lowercase; regression tests run against real production column shapes, not the fixture's assumptions.
3. **Binding guard**: escape literal % as `%%` in parameterized SQL, locked by a static assertion; watch one real bound execution on the first day a new query path ships — the only window that confirms the real path actually works.

The third is the most counterintuitive and the cheapest: in the five-day outage, every piece — static tests, offline replay, stub binding — looked reasonable alone; only real execution exposed the gap. One minute of watching the first production run against five days of failures.

## Notes

<InfoBox variant="warning" title="Notes">

- **When introducing a double, answer "which layer does it skip"**: stubs, fixtures, and replay scripts all earn their keep — but if the skipped thing is real production binding behavior, another test must cover it, or the suite verifies a world that doesn't exist.
- **Check that the path actually executed before trusting "it was green before"**: an unexecuted path says nothing about regression; the day data first flows through a new path is its real ship date.
- **Silent fallbacks must leave a trace**: an except KeyError that switches to fallback text should at least log or alert — otherwise downstream just sees a missing section with nothing to investigate.
- **psycopg2 only parses % when parameters are bound**: an unparameterized execute() leaves % untouched — don't blanket-escape %% on parameterless queries; that pollutes the other side.

</InfoBox>

## FAQ

### Why does psycopg2 raise IndexError: tuple index out of range on a LIKE query?

With parameters bound, psycopg2 parses every % in the SQL text as a placeholder. The literal % in `LIKE 'rv:%'` becomes a second placeholder against 1 real parameter, so execute() fails on the spot. Escape it as `%%`. Note psycopg2 only parses % when parameters are passed — an unparameterized execute leaves % untouched.

### Why do tests stay green while the production DAG run fails?

Each test leaned on a double that skipped the layer that broke: offline replay bypasses XCom serialization, fixture column shapes bypass PostgreSQL identifier folding, a stub cursor bypasses psycopg2 parameter binding. We hit all three in two weeks — Nov 27, Nov 29, and Dec 9, 2026, the third failing 5 days straight before diagnosis.

### How do I keep pandas Timestamp out of XCom?

Cast at the SQL boundary: emit time columns with `::date` (or `to_char`) so the DataFrame only carries date strings. pd.Timestamp cannot pass XCom's JSON serializer — the same serializer rejects NaN through `json.dumps(allow_nan=False)`.

---

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
