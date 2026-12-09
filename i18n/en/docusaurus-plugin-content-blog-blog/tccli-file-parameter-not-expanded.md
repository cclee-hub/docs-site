---
title: "Tencent tccli file:// Not Working? Inline the JSON Instead"
description: "tccli only expands file:// on the --cli-input-json channel. A single parameter sends the literal path string, so CAM CreatePolicy fails. Inline with $(cat)."
date: 2026-12-09
tags: [Tencent Cloud, CLI, DevOps]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Why does tccli return Invalid policy grammar on CreatePolicy?"
    a: "A single-parameter file:// prefix is not expanded — the literal string file:///tmp/policy.json is sent as the value, so CAM receives path text instead of policy JSON and the syntax check fails. Confirmed on tccli 3.1.182.1."
  - q: "Which tccli parameters support file://?"
    a: "Only the full-request --cli-input-json channel reads a file via file://. Single-parameter file:// was not expanded in 3.1.182.1; inline the content with $(cat file) or switch to --cli-input-json."
---

While calling CAM `CreatePolicy` through tccli, the file passed via `--PolicyDocument file://policy.json` never took effect — the API kept returning `InvalidParameter` with the message `Invalid policy grammar`.

Ran into this while building [CCLee Server Sentinel](/docs/server-sentinel) — managed monitoring and backup assurance for Linux servers, covering performance, availability, security, and backups.

## TL;DR

tccli does not expand the `file://` prefix on single parameters — the path string enters the request body verbatim. Inline the file content (`"$(cat policy.json)"`) or switch to the `--cli-input-json` full-request channel, and the problem disappears.

## The Symptom

`policy.json` is valid JSON and the command looks routine, yet the error points at policy syntax:

```bash
tccli cam CreatePolicy \
  --PolicyName demo-policy \
  --PolicyDocument file://policy.json
```

The server kept rejecting the request with:

```text
Invalid policy grammar
```

The error code matches the `InvalidParameter.*Error` family. Seven submissions in a row failed on exactly this error — no matter how the JSON content was adjusted, the result never changed.

## Root Cause: file:// Only Expands on the --cli-input-json Channel

The reason "the policy file parameter does nothing" is not the JSON and not permissions — it is tccli's file-reading mechanism: `_get_paramfile` only hooks into the `--cli-input-json` full-request channel. The single-parameter form `--PolicyDocument file://policy.json` never passes through that entry point, so the `file://` prefix is treated as plain text and the path string `file:///tmp/policy.json` enters the request body verbatim.

What the server receives is a string starting with `file://`, not policy JSON — so the policy syntax check naturally reports `Invalid policy grammar`. This behavior was confirmed on tccli 3.1.182.1.

## Fix

Inline the file content with `$(cat)` for single parameters; use the `--cli-input-json` full-request channel when there are many parameters.

**Option 1: inline the content (minimal change)**

```bash
tccli cam CreatePolicy \
  --PolicyName demo-policy \
  --PolicyDocument "$(cat policy.json)"
```

**Option 2: the --cli-input-json full-request channel**

```bash
tccli cam CreatePolicy --cli-input-json file://create-policy.json
```

`create-policy.json` is the complete request body:

```json
{
  "PolicyName": "demo-policy",
  "PolicyDocument": {
    "version": "2.0",
    "statement": [
      {
        "effect": "allow",
        "action": ["cos:GetService"],
        "resource": "*"
      }
    ]
  }
}
```

### Verification: single-variable comparison

Same content, same version, same command line — only the passing style changed: the `file://` form failed seven times, inlining the content passed on the first try. The problem is locked to the parameter-passing style, not the policy content. Other Tencent Cloud CLI calls in backup scripts deserve the same check — we hit a[tool verb-table mismatch](/blog/coscli-v1-cp-rm-sync-lhcos) while debugging coscli v1, the same kind of "behavior the docs don't spell out."

<InfoBox variant="warning" title="Note">

When other APIs throw similar `InvalidParameter.*Error` "invalid content" errors, check how the value is passed before checking the content itself. The `file://` expansion behavior is as measured on tccli 3.1.182.1; if newer versions document different behavior, the official docs win.

</InfoBox>

## FAQ

### Why does tccli return Invalid policy grammar on CreatePolicy?

A single-parameter `file://` prefix does not trigger file reading — `file:///tmp/policy.json` is sent verbatim as the value; CAM receives path text instead of policy JSON, and the check fails. Confirmed on tccli 3.1.182.1.

### Which tccli parameters support file://?

The `--cli-input-json` full-request channel reads a complete request file via `file://`; the single-parameter `file://` prefix does not expand. To pass file content, inline it with `$(cat file)` or switch to `--cli-input-json`.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
