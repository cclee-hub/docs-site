---
title: "Clash Verge: config not applying, failover not switching"
description: "Clash Verge profile edits no-op after reloads, the fallback group sits on a dying node amid loss? Three silent mihomo behaviors, with fixes and group params."
date: 2026-11-28
tags: [Clash, mihomo, macOS, Troubleshooting]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Why don't my Clash Verge profile changes take effect?"
    a: "The in-app reload and a core-only restart don't rerun the config chain; the runtime config (clash-verge.yaml) regenerates only when the profile is re-activated or the app fully restarts. From the command line: pkill -f \"[C]lash Verge.app\" to kill everything, then open -a \"Clash Verge\". Verify by checking the runtime file's mtime."
  - q: "Why doesn't the Clash fallback group switch when a node degrades?"
    a: "fallback only switches on probe failure. The default probe interval is 300 seconds, and one lucky successful probe marks the node alive — during partial packet loss the probe stays green while real traffic times out. Tightening the group to interval 60, timeout 2000, max-failed-times 2, expected-status 204 measured at roughly 10 seconds to switch and 35 seconds to fail back in a block/unblock test."
  - q: "How do I check which node a Clash failover group is currently using?"
    a: "Read the core log's dial records, or query the group through the external-controller API: curl --unix-socket <sock-path> http://localhost/proxies/{group} — the now field in the response is the currently selected node. The UI can disagree with reality; the core log and API are authoritative."
---

Profile edits in Clash Verge that do nothing after an in-app reload and a core restart; then, during a bout of link packet loss, business requests timing out en masse while the failover group sits motionless on the failing node. Two unrelated-looking symptoms with the same root: silent mihomo behaviors where what the UI shows and what the core does come apart.

Ran into these while maintaining Clash Verge on my own Mac — three mihomo behaviors where "did the config apply" and "is this node healthy" can't be judged from the UI at all; only the file mtime, the core log, and the API tell the truth.

## TL;DR

Three silent behaviors, each with its own tell and fix:

- **Config changes not applying**: the runtime config (the final generated `clash-verge.yaml`) only regenerates on profile re-activation or a full app restart; the in-app reload and a core-only restart don't count. Verify = check its mtime; full restart = `pkill -f "[C]lash Verge.app"` then `open -a "Clash Verge"`.
- **Failover group not switching**: a probe blind spot — the default interval is 300 seconds and one lucky probe marks the node alive. Tighten the group (`interval: 60` / `timeout: 2000` / `max-failed-times: 2` / `expected-status: 204`), put the preferred node first; a block/unblock test measured ~10 seconds to switch and ~35 seconds to fail back.
- **Wrong node picked at startup**: before the first node's first probe completes, the group may pick a later node from existing results. Triggering a group delay test (`GET /group/{name}/delay`) fixes it immediately; leaving it alone self-heals within 300 seconds.

## Scenario 1: Profile edits not applying? Runtime only regenerates on re-activation

The in-app reload and a core-only restart never update the runtime config; it regenerates only when the profile is re-activated or the app fully restarts — to know whether your change applied, check the runtime file's mtime.

### Symptoms

After editing the profile, hitting "Reload" in the app, even restarting the core from the command line, the proxy groups still show the old config. Checking the runtime file:

```bash
ls -l ~/Library/Application\ Support/io.github.clash-verge-rev.clash-verge-rev/clash-verge.yaml
# mtime unchanged — the config chain never reran
```

Subtler still: `pkill -x "Clash Verge"` matches the process name exactly and kills only the UI process — the mihomo core keeps running the old config.

### Root cause

The runtime is generated from the profile chain (base profile + global Script/Merge), and that chain only reruns at two moments: profile re-activation, and a full app restart. The reload button and a core-only restart are neither.

### Fix

```bash
# Full restart from the command line: kill the core too ([C] stops pkill from matching itself)
pkill -f "[C]lash Verge.app"
open -a "Clash Verge"
```

Or re-select the current profile in the UI — equivalent.

One API detail worth knowing: this build routes the external controller over a unix socket (the runtime config's `external-controller-unix` field points at `verge-mihomo.sock` in the system temp directory), so calls carry the socket path:

```bash
curl --unix-socket /path/to/verge-mihomo.sock http://localhost/proxies/{group}
```

## Scenario 2: Failover group not switching? The probe blind spot

A fallback group only switches on probe failure; with a long probe interval and a single lucky probe marking the node alive, business traffic times out through partial-loss windows while the group sits still — that's not a broken fallback, it's a probe blind spot.

### Symptoms

During intermittent packet loss between my machine and the VPS, business connections timed out en masse — the core log recorded 464 dial timeouts, peaking at 245 per minute — while both servers checked out completely clean. The link healed itself and everything recovered; the group's `now` field never moved. The failover group never switched, not once.

### The tell

**Core log dial timeouts spiking + group `now` unchanged = probe blind spot**, not a broken fallback. One more confirmation: the interruptions hit plain TCP connections too, so it was link-layer packet loss between the machine and the VPS, not anything protocol-specific.

### Root cause

A fallback group's only switching signal is probe failure, and two defaults stack into the blind spot:

1. The probe interval defaults to 300 seconds — an entire incident window can slip past between probes;
2. The probe URL (gstatic's generate_204) marks the node alive after a single lucky success — during partial loss the probe stays green while real traffic is already failing en masse.

### The detour

Servers first: both VPS checked for process state, 443 listeners, restart records, OOM, logs — all clean. The servers genuinely were fine; the question was who decides when to switch. Comparing the core log against the group state exposed the probe blind spot.

### Fix

```yaml
proxy-groups:
  - name: "failover"
    type: fallback
    proxies: [preferred, backup]  # the node traffic should favor goes first
    url: "https://www.gstatic.com/generate_204"
    interval: 60          # the default 300 is far too long
    timeout: 2000         # milliseconds
    max-failed-times: 2   # two consecutive failures mark the node down
    expected-status: 204
```

Verified by blocking the first node with pf: the group switched to the backup in about 10 seconds, and failed back about 35 seconds after the block lifted — switching went from "may never trigger" to "deterministically triggers within minutes".

One more blind spot deserves its own line: **a green probe URL ≠ a working service port**. A 204 only proves the HTTP exit is alive; if the real traffic runs over IMAP or a custom TCP port, probes stay green while the service is down. Keep the probe URL as close to the real protocol and port as possible.

## Scenario 3: Group picks the wrong node at startup? The first-probe gap

At startup a fallback group may pick a later-listed node because the first node's initial probe hasn't finished yet; triggering one group delay test fixes it immediately, and leaving it alone self-heals within 300 seconds.

### Fix

```bash
curl --unix-socket /path/to/verge-mihomo.sock http://localhost/group/{name}/delay
```

The group test measures every node in the group at once and moves `now` back to the first node. Without intervention, the first interval cycle heals it — knowing the gap exists means you won't misread the first few minutes after startup as "the group is broken".

<InfoBox variant="warning" title="Watch out">

- `pkill -x "Clash Verge"` kills only the UI, not the core; to take down both use `pkill -f "[C]lash Verge.app"`.
- To pin a node manually use `PUT /proxies/{group}` (node name in the body); to return to automatic scheduling use `DELETE /proxies/{group}` to clear the fixed selection — `PUT` with an empty node name returns 400.
- The three-piece kit for "did my config apply": runtime file mtime, group `now` field, core log — never the UI.
- Keep the probe URL close to the real protocol and port; a gstatic 204 only proves the HTTP exit is alive.

</InfoBox>

## FAQ

### Why don't my Clash Verge profile changes take effect?

The in-app reload and a core-only restart don't rerun the config chain; the runtime config (clash-verge.yaml) regenerates only when the profile is re-activated or the app fully restarts. From the command line: `pkill -f "[C]lash Verge.app"` to kill everything, then `open -a "Clash Verge"`. Verify by checking the runtime file's mtime.

### Why doesn't the Clash fallback group switch when a node degrades?

fallback only switches on probe failure. The default probe interval is 300 seconds, and one lucky successful probe marks the node alive — during partial packet loss the probe stays green while real traffic times out. Tightening the group to interval 60, timeout 2000, max-failed-times 2, expected-status 204 measured at roughly 10 seconds to switch and 35 seconds to fail back in a block/unblock test.

### How do I check which node a Clash failover group is currently using?

Read the core log's dial records, or query the group through the external-controller API: `curl --unix-socket <sock-path> http://localhost/proxies/{group}` — the `now` field in the response is the currently selected node. The UI can disagree with reality; the core log and API are authoritative.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
