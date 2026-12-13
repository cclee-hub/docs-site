---
title: "Bash 3.2 unbound variable? A multibyte char right after $var"
description: "On macOS Bash 3.2, $var followed by a multibyte character in double quotes corrupts the variable name and crashes with set -u. Brace it: ${var}."
date: 2026-12-13
tags: [Bash, macOS, Deployment]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Why does the same bash script crash on macOS but pass on Linux?"
    a: "macOS ships /bin/bash 3.2 (released 2007), whose variable-name parsing has an old multibyte defect: when $var is followed by a multibyte character in double quotes, the first byte gets swallowed into the name, the variable never exists, and set -u aborts. Linux distros run bash 5.x, which parses the same line correctly."
  - q: "How do I find every affected line in a script?"
    a: "Scan for $NAME immediately followed by a non-ASCII byte: perl -ne 'print \"$.: $_\" if /\\$[A-Za-z_]\\w*[^\\x00-\\x7F]/' script.sh. Rewrite each hit as ${var} — braces terminate the name identically on 3.2 and 5.x, and a re-scan returning zero confirms the cleanup."
---

While writing deployment scripts for a Node.js service deployed to a cloud server, the `/bin/bash` 3.2 + `set -u` combination crashed the script in the least likely place — a success-marker echo line — with `unbound variable`, while the same script ran clean under bash 5 on Linux.

## TL;DR

Bash 3.2's variable-name parsing has a multibyte defect: when `$var` inside double quotes is followed by any multibyte character (full-width punctuation, CJK text), 3.2 swallows the character's **first byte** into the name (`kv` becomes `kv<0xEF>`). That variable never exists, and `set -u` aborts. Bash 5.3 parses the same line fine. Fix: always write `${var}` — braces terminate the name; sweep legacy scripts with the perl pattern `$[A-Za-z_]\w*[^\x00-\x7F]`.

## Symptoms

The deploy script aborts on lines that print success markers:

```text
deploy.sh: line 47: kv<EF>: unbound variable
```

Three counter-intuitive traits:

1. Every crash sits on a "success path" — output lines that tests and dry runs never cover
2. The same line works on Linux bash 5.3
3. The reported variable name contains an invisible byte; the source code only shows `kv`

## Root cause: Bash 3.2 parses variable names past the multibyte boundary

Bash parses `$var` inside double quotes byte by byte: legal name characters are `[A-Za-z0-9_]`, and any other byte terminates the name. In 3.2, a multibyte character's **first byte** leaks into the name.

When `kv` is followed by a full-width colon (UTF-8 `EF BC 9A`), 3.2 resolves the name as `kv\xEF` instead of `kv`:

| Bash version | Parsing of `"…$kv："` | Behavior |
|---|---|---|
| 3.2 (macOS /bin/bash) | Name becomes `kv<0xEF>` | Variable missing, `set -u` aborts |
| 5.3 (common on Linux) | Name is `kv`, character stays in the string | Prints normally |

Detour worth noting: I first hunted for "special characters in the line content" and found no pattern — until I noticed every crash line contained full-width characters (✓, full-width colons) and every one was a success-echo line. Success lines are where `$var` + full-width punctuation combinations concentrate, which is why the business-logic lines never crashed.

## Fix

1. Replace every `$var` with `${var}` — braces terminate the name identically on 3.2 and 5.x:

```bash
echo "Deploy done: ${kv}"    # was: echo "Deploy done: $kv"
```

2. Sweep legacy scripts first, matching a `$NAME` immediately followed by a non-ASCII byte:

```bash
# List affected lines with numbers
perl -ne 'print "$.: $_" if /\$[A-Za-z_]\w*[^\x00-\x7F]/' deploy.sh

# Rewrite to braced form (back up first)
perl -pi -e 's/\$([A-Za-z_]\w*)([^\x00-\x7F])/\$\{$1\}$2/g' deploy.sh
```

3. Re-scan until zero hits, then run a full deployment rehearsal.

<InfoBox variant="warning" title="Caveats">

The defect only fires when `$var` inside **double quotes** is followed by a multibyte character; single-quoted and unquoted forms are safe — but do not "fix" it by dropping the quotes, since that changes word-splitting and glob semantics. Installing a newer bash does not help either: a script with `#!/bin/bash` still runs the system's 3.2.

</InfoBox>

If you also hit crashes from **empty arrays** under bash 3.2 + `set -u`, that is a separate pitfall in the same family: [bash 3.2 set -u: empty array expansion aborts the script](/blog/bash32-setu-empty-array-unbound).

## FAQ

### Why does the same script crash on macOS but pass on Linux?

macOS ships `/bin/bash` 3.2 (2007 — Apple froze the system bash over GPL licensing), whose name parsing carries this multibyte defect; Linux distros run bash 5.x and terminate the name correctly at the multibyte character. Identical shebang, divergent behavior.

### How do I find every affected line in a script?

Scan for the pattern `$NAME` + non-ASCII byte with perl: `perl -ne 'print "$.: $_" if /\$[A-Za-z_]\w*[^\x00-\x7F]/' script.sh`, then rewrite hits as `${var}`. ASCII bytes terminate the name correctly; a multibyte lead byte gets swallowed on 3.2 — which is exactly why one variable works on some lines and aborts on others.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
