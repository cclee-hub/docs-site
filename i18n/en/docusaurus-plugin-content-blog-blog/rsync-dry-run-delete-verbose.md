---
title: "rsync dry run shows no deleting lines? You forgot -v"
description: "Without -v, rsync --delete --dry-run prints no file lines, grep '^deleting ' stays empty and 2>/dev/null hides real errors — add -v and keep stderr visible."
date: 2026-12-13
tags: [rsync, Linux, DevOps]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Why does rsync dry run show no output?"
    a: "In non-verbose mode a dry run only simulates and prints no per-file lines — deleting lines included. The delete-scope grep stays empty and the check passes forever. Add -v to get the per-file listing."
  - q: "How do I verify the scope of rsync --delete deletions?"
    a: "Run rsync -avn --delete, capture '^deleting ' lines, and assert them against a whitelist; use || true to absorb grep's no-match exit code; never use 2>/dev/null — it launders rsync's own errors into 'nothing to delete'."
---

A deployment script's "delete-scope check" — `rsync --delete --dry-run` piped into a grep assertion — had passed every run since day one, until a real accidental deletion proved the check had never guarded anything.

## TL;DR

`rsync --dry-run` in non-verbose mode prints **no file lines at all**, so `grep '^deleting '` is always empty and the scope check always passes; `2>/dev/null` additionally launders rsync's own errors into the same "nothing to delete". Fix: add `-v` to the dry run, keep stderr via `2>&1`, absorb grep's no-match code with `|| true`, and assert deletions against a whitelist.

## Symptoms

```bash
# The original check: dry-run, capture deleting lines against a whitelist
rsync -an --delete src/ host:dst/ | command grep '^deleting '
# → always empty, no matter how many files the real run would delete
```

Three compounding factors:

1. The dry run "always passes" — no failure trace anywhere in the script
2. `2>/dev/null`, added for noise, also swallowed connection errors — failures disguised as an empty plan
3. grep's no-match exit code was further neutralized by a `|| true`

Detour: I first assumed `--dry-run` prints a full plan like most plan-mode tools and suspected a bad grep pattern — a local test against an empty directory showed non-verbose dry-run prints no file lines whatsoever.

## Root cause: dry-run's listing is a function of -v

An rsync dry run simulates transfer and deletion without touching disk; its per-file output — including `deleting` lines — belongs to **verbose behavior**. Without `-v`, the default mode prints only a summary (often nothing), so the assertion's subject is permanently the empty set:

```text
Expected: dry-run prints deleting lines → grep vs whitelist → blocks over-scoped deletes
Actual:   no -v → no lines → empty match → always "passes"
```

## Fix

```bash
# 1. -v is the only switch for deleting lines
del_plan=$(rsync -avn --delete src/ host:dst/ 2>&1 | command grep '^deleting ' || true)

# 2. Whitelist assertion: any deleting line outside expectations fails the deploy
while IFS= read -r line; do
  case "$line" in
    */keep-this/*) ;;                    # whitelisted, allow
    *) echo "over-scoped delete: $line" >&2; exit 1 ;;
  esac
done <<EOF
$del_plan
EOF

# 3. stderr stays visible: 2>&1 instead of 2>/dev/null
```

Three rules: `-v` is the only switch for deleting lines; `2>&1` replaces `2>/dev/null` so real errors stay visible; `|| true` only absorbs grep's no-match code — rsync's own failure needs a separate check (`rsync error` in output or a non-zero exit aborts the run).

<InfoBox variant="warning" title="Caveats">

`rsync -a` carries an unrelated backup trap: it resets destination mtimes, which makes freshly pulled backups look stale and gets them deleted by cleanup jobs — see [rsync -a resets destination mtime and fresh backups get deleted](/blog/rsync-a-resets-mtime-fresh-backup-deleted). Audit both while you are in there.

</InfoBox>

## FAQ

### Why does rsync dry run show no output?

A dry run's per-file listing (deleting lines included) is verbose output; without `-v` the mode only simulates and prints nothing per-file. Scope checks must use `rsync -avn --delete`.

### How do I verify the scope of rsync --delete deletions?

Dry-run with `-v`, capture `^deleting ` lines, assert each against a whitelist, absorb grep's no-match code with `|| true`, and keep stderr through `2>&1`. Any check whose "empty means pass" shape exists should be falsified once — feed it a sample that must match and confirm the assertion can actually FAIL, otherwise the check is dead code.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
