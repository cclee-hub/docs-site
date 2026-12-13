---
title: "ssh remote psql syntax error? Quotes are lost in reassembly"
description: "The remote shell reparses the command line, so local quotes never survive — SQL parentheses become shell syntax. Quote each token or pass an assembled string."
date: 2026-12-13
tags: [SSH, PostgreSQL, DevOps]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Why do quotes disappear when I run a quoted command over ssh?"
    a: "Quotes are consumed twice: your local shell strips one layer, then ssh reassembles the remaining arguments into a single space-joined string, and the remote login shell parses that string from scratch. The local quoting structure never reaches the remote side."
  - q: "How do I pass a quoted SQL statement to psql over ssh safely?"
    a: "Apply POSIX single-quote escaping on the client (every ' becomes '\\''), assemble the full string once, and hand it to ssh in one piece; run psql with -v ON_ERROR_STOP=1 so failures are visible. Verify first with ssh host echo to see exactly what string the remote side received."
---

In the deployment script of a Node.js + PostgreSQL service, a psql bookkeeping query sent through ssh into a remote container failed as shell syntax even though the SQL was locally valid. Worse: once the psql error got swallowed, a failed ledger query masqueraded as an "empty ledger" and the incremental deploy decided every migration was pending — re-applying all of them.

## TL;DR

ssh does not preserve quoting: the local shell consumes one layer, ssh **rejoins the remaining arguments with spaces** into one string, and the remote login shell **parses it again** — `"select (count(*))"` arrives as bare `select (count(*))` and the parentheses become subshell syntax. Fix: POSIX single-quote escaping on the client (every `'` becomes `'\''`), assemble **one string**, hand it to ssh once; add `-v ON_ERROR_STOP=1` on the psql side.

## Symptoms

```bash
ssh host sudo docker exec -i pg psql -c "select (count(*)) from t"
# remote: syntax error near unexpected token `('
```

Two aggravating companions:

1. Ledger INSERTs with nested quotes crash the same way; no local quoting variation gets through
2. If psql's stderr gets silenced on the same channel, a failed ledger read masquerades as an empty ledger — the deploy then treats **all** migrations as pending and re-applies them

An unrelated trap that mixes in easily: on PG16, referencing a missing schema through a qualified name (`schema.table`) also reports `relation "x.y" does not exist` — a table-level error, so error severity cannot prove whether the schema exists.

## Root cause: ssh reassembles arguments, the remote shell reparses

The ssh client joins its trailing arguments with spaces into **one string**; the remote login shell then parses that string from scratch. Local quotes are consumed during the first parse and never appear in the reassembled text:

```text
Local:  ssh host psql -c "select (count(*))"
  → local shell yields 3 args: [psql] [-c] [select (count(*))]
  → ssh reassembles:  psql -c select (count(*))
  → remote shell re-parses: ( … ) reads as subshell syntax → error
```

Detour: I first suspected psql escaping and docker exec, cycling through quote styles and escapes — until `echo` on the remote reproduced the reassembled string and made it obvious the problem lived in the transport layer, not psql.

## Fix

1. POSIX single-quote escaping on the client; assemble one string:

```bash
sq() { # POSIX single-quote escaping: every ' becomes '\''
  local s=$1 q="'"
  printf "'%s'" "${s//$q/$q\\$q$q}"
}

sql="select (count(*)) from migrations where applied = true"
ssh host "sudo docker exec pg psql -v ON_ERROR_STOP=1 -c $(sq "$sql")"
```

This behaves identically on bash 3.2, bash 5.x, and the remote sh.

2. Never silence psql: `-v ON_ERROR_STOP=1` plus output checks; any failure aborts the deploy. The only tolerated "empty" is a positively identified first-run empty ledger (stderr contains `does not exist` on the very first bookkeeping read) — everything else aborts.

3. Verify the channel before debugging SQL: `ssh host echo $(sq "$sql")` shows the exact string the remote received; align it byte for byte with the local expectation first.

<InfoBox variant="warning" title="Caveats">

Any SQL or command carrying parentheses, nested quotes, or `$` variables must be safely quoted on the client before crossing ssh. And remember PG16 reports `relation "x.y" does not exist` for a missing schema too — check `information_schema` or `\dn` for schema existence instead of reading error severity.

</InfoBox>

A swallowed psql error is an even more common failure mode than quote loss: [psql reports errors but exits 0 — silent failures with empty output](/blog/psql-silent-error-exit-0). The same "remote command gets mangled" family also shows up on Alibaba Cloud: [Alibaba Cloud Assistant corrupts delivered files — do not assemble code with heredocs in RunCommand](/blog/aliyun-runcommand-heredoc-parse-error).

## FAQ

### Why do quotes disappear when I run a quoted command over ssh?

Because quoting passes through two parsers: the local shell strips one layer and splits arguments, ssh re-joins those arguments with spaces into a single string, and the remote shell parses that string from scratch. ssh has exactly one string channel — grouped local quoting cannot survive it.

### How do I pass a quoted SQL statement to psql over ssh safely?

Escape on the client with POSIX single-quote rules (`'` → `'\''`), assemble one string, pass it once, and run psql with `-v ON_ERROR_STOP=1`. Before shipping, confirm with `ssh host echo $(sq "$sql")` that the remote sees the exact original string.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
