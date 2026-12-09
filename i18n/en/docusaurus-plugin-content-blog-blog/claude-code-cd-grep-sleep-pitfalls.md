---
title: "cd/grep/sleep Misbehave in Claude Code? 3 Hidden Behaviors"
description: "cd persists only after the whole command succeeds, grep is a ugrep wrapper that miscounts, sleep is blocked. Fix: explicit cd, command grep -a, remote ssh."
date: 2026-12-09
tags: [Claude Code, CLI, AI Workflow]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Why does cd not persist between commands in Claude Code?"
    a: "Directory state is kept only when the whole command succeeds: in `cd project && failing-step`, the cd itself works but any later failure rolls the working directory back. Always prefix multi-step commands with an explicit `cd <absolute-path> &&`, and run acceptance commands one at a time instead of chaining with ; or &&."
  - q: "Why is bash denied by auto mode in Claude Code?"
    a: "Auto mode blocks some commands by design — foreground `sleep` is a direct example: the session rejects idle waiting outright. The workaround is moving the wait into a remote command: `ssh <host> 'sleep 120; curl -sf http://localhost:8080/health'` runs the sleep remotely and returns both the wait and the check result."
  - q: "What shell does Claude Code use?"
    a: "Commands run through a snapshot-based shell whose tools may be replaced — grep resolves to a ugrep wrapper function, not the system BSD grep. That wrapper silently returns nothing with rc=1 on some -c counts and mislabels special-byte files as Binary matches. For exact counts, call `command grep -a` to bypass the wrapper."
---

Three behaviors, three separate investigations, three conclusions that each looked like "the command is broken": cd clearly succeeded yet the next command landed back in the original directory; grep counted files wrong; sleep was refused outright. The common thread: the session shell is not the bare shell you assumed.

Hit while building automation workflows around [CCLee Task Stack](/docs/task-stack) — task and progress tracking that runs through daily session operations.

## TL;DR

Three hidden Claude Code session behaviors: ① `cd` persists only if the whole command succeeds — any later step's failure rolls the directory back; ② `grep` is shadowed by a ugrep wrapper function that miscounts; ③ foreground `sleep` is blocked. Fixes: explicit `cd <absolute-path> &&` prefixes, `command grep -a` for exact counts, and moving waits into remote ssh commands.

## Scenario 1: cd Rolls Back on Command Failure

**Symptom**: a multi-step command like `cd project && failing-step` — the cd works, a later step fails, and the *next* command executes back in the session's original directory, breaking every relative path into `project/`.

**Behavior**: directory state survives only if the entire command succeeded; any failure in the chain rolls the cd back with it.

**Fix**: write the full prefix explicitly — `cd <absolute-path> &&` — on every multi-step command, never relying on directory state left by the previous command. Run acceptance commands one at a time, no `;` or `&&` chaining: each command's success or failure stays independently attributable.

## Scenario 2: grep Is a Wrapper, Counts Are Wrong

**Symptom** (2026-12-04, root cause of two rounds of false deploy-assertion readings):

- `grep -c` silently returned nothing on some files, exit code 1 — indistinguishable from "no matches"
- Files containing special bytes were misreported as `Binary matches`, dropping them from counts
- Assertions judged on those readings — wrong twice

**Behavior**: in-session `grep` is not the system BSD grep. The shell snapshot replaces it with a **ugrep wrapper function**. The semantic difference is silent: you believe you're getting grep's behavior; a different implementation actually runs.

**Fix**: anywhere readings matter — deploy assertions, acceptance scripts, anything with counts or pass/fail logic — call `command grep -a` to bypass the wrapper and hit the real grep over text streams. Casual filtering can keep plain grep; judged numbers cannot.

## Scenario 3: Foreground sleep Is Blocked

**Symptom**: cooldown waits — port-ready checks after a service restart, rate-limit window resets — die immediately: foreground `sleep 120` is refused.

**Behavior**: the session blocks idle foreground waiting. Not a bug, a guardrail — but it kills the most natural wait idiom.

**Fix**: move the sleep into the remote command: `ssh <host> 'sleep 120; curl -sf http://localhost:8080/health'`. The remote side sleeps normally, and the command returns with both the elapsed wait and the check result — zero local idle time.

## One Thread Through Three Behaviors: It's Not a Bare Shell

Conditional cd persistence, a shadowed grep, a blocked sleep — none are problems with the commands themselves; they're the session environment reshaping the shell. The rules collapse to two: **declare every precondition explicitly** when state matters (absolute paths, `command` prefixes), and **move restricted operations to an unrestricted execution layer** (remote ssh). For assertion and acceptance readings: suspect the collector first, the target second.

<InfoBox variant="warning" title="Note">

These three behaviors were verified on a macOS local session; the fine-grained semantics (especially cd rollback) may shift across versions. But the structural layer — "session shell ≠ bare shell" — holds, and automation designed around explicit preconditions + wrapper bypass won't be wrong. When assertion readings look odd, re-run the same command in a bare terminal and compare.

</InfoBox>

"Distrust the collector first" has a sibling case: local curl rides the proxy exit by default, so intermittent deploy-check 000s get blamed on the origin — see [curl Deploy Checks Give 000? Compare Proxy vs Direct First](/blog/curl-deploy-assert-proxy-or-direct).

## FAQ

### Why does cd not persist between commands in Claude Code?

Directory state is kept only when the whole command succeeds: in `cd project && failing-step`, the cd itself works but any later failure rolls the working directory back. Always prefix multi-step commands with an explicit `cd <absolute-path> &&`, and run acceptance commands one at a time instead of chaining with ; or &&.

### Why is bash denied by auto mode in Claude Code?

Auto mode blocks some commands by design — foreground `sleep` is a direct example: the session rejects idle waiting outright. The workaround is moving the wait into a remote command: `ssh <host> 'sleep 120; curl -sf http://localhost:8080/health'` runs the sleep remotely and returns both the wait and the check result.

### What shell does Claude Code use?

Commands run through a snapshot-based shell whose tools may be replaced — grep resolves to a ugrep wrapper function, not the system BSD grep. That wrapper silently returns nothing with rc=1 on some -c counts and mislabels special-byte files as Binary matches. For exact counts, call `command grep -a` to bypass the wrapper.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
