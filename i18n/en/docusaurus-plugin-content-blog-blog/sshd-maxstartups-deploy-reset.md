---
title: "SSH connection reset during deploys? sshd MaxStartups"
description: "Rapid ssh bursts from one deploy host trip sshd's 10:30:100 unauthenticated limit — reuse a single ControlMaster connection and cap PerSourceMaxStartups."
date: 2026-12-13
tags: [SSH, Server Security, DevOps]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Why does my deploy script's parallel ssh connections die with connection reset by peer?"
    a: "sshd's maxstartups (default 10:30:100) allows only 10 unauthenticated connection slots; sustained brute-force scanning fills them with preauth attempts, after which legitimate connections are dropped probabilistically — the log shows beginning MaxStartups throttling. Which connection dies depends on slot occupancy at that instant, so the reset position looks random."
  - q: "What is the difference between PerSourceMaxStartups and MaxStartups?"
    a: "MaxStartups caps the global unauthenticated pool (10:30:100 = 30% drop probability past 10, hard reject at 100); PerSourceMaxStartups caps unauthenticated connections per source IP — Ubuntu 8.9p1 backports it. Setting 6, below the global start threshold, locks an abusive source to its own quota without affecting anyone else."
---

Deploying a Node.js service to a shared cloud server that faces the public internet, the deploy script fires about 10 ssh connections within a minute (backup, staging, rsync×3, rehearsal, placement, verification) — and intermittently dies with `connection reset by peer`, at a different step each time.

## TL;DR

sshd's default `maxstartups 10:30:100` provides 10 unauthenticated slots; sustained brute-force scanning fills them, and the deploy's burst of connections hits probabilistic drops. Two fixes: make the deploy script reuse **one ControlMaster connection** end to end (socket per PID, closed by an EXIT trap), and on the server set `PerSourceMaxStartups 6` — per-source-IP cap on unauthenticated connections — leaving the global MaxStartups untouched.

## Symptoms

1. Occasional `connection reset by peer` during deploys, at a random step
2. Manual single connections never fail; only the burst segment does
3. Server-side evidence: auth log full of brute-force scanning (multiple preauth attempts per second) plus `beginning MaxStartups throttling` and `drop connection #N … past MaxStartups`; `sshd -T` shows `maxstartups 10:30:100` (the default); fail2ban absent, ufw inactive

Detour: proxy links and network flapping were the first suspects, and retry logic got rewritten — but resets clustered exclusively in the burst segment while single connections never failed. That distribution pointed at server-side connection gating, confirmed by the `MaxStartups throttling` log lines.

## Root cause: sshd MaxStartups runs a shared unauthenticated pool

`maxstartups start:rate:full` means: past `start` (10) unauthenticated connections, sshd drops new ones with `rate` (30%) probability, and hard-rejects at `full` (100). The pool does not distinguish sources — every preauth attempt from scanners occupies a slot, so a legitimate deploy connection competes against a probabilistic drop decision.

That explains both the reset and its randomness: whether a given connection survives depends on slot occupancy at that instant.

## Fix

1. Deploy side: one multiplexed connection for the whole run:

```bash
CMS="/tmp/ssh-deploy-$$"                       # per-PID socket; concurrent deploys don't collide
SSHOPTS="-o ControlMaster=auto -o ControlPath=$CMS -o ControlPersist=600"
cleanup() { ssh -O exit -S "$CMS" host 2>/dev/null || true; }
trap cleanup EXIT                              # closed on success and failure alike

ssh $SSHOPTS host 'mkdir -p /tmp/deploy'
rsync -e "ssh $SSHOPTS" -av build/ host:/tmp/deploy/   # rsync -e rides the same channel
ssh $SSHOPTS host 'bash -s' < install.sh
```

Measured effect: one TCP session for the entire deploy; six logical sessions correspond to a single ESTAB connection on the server.

2. Server side: cap unauthenticated connections per source, below the global start threshold:

```bash
# /etc/ssh/sshd_config.d/60-per-source.conf (back up sshd_config first)
PerSourceMaxStartups 6
# validate and apply: sshd -t && systemctl reload sshd
```

Measured: once one source IP fills its 6 slots, the 7th connection is closed and login recovers as soon as a slot frees; the global `maxstartups 10:30:100` stays untouched, and the multiplexed deploy channel no longer competes in the unauthenticated pool.

<InfoBox variant="warning" title="Caveats">

Diagnose in order: grep auth log for `MaxStartups` → `sshd -T` for effective values → multiplex on the deploy side first (needs no server privileges) → only then consider PerSourceMaxStartups. Firewalls and fail2ban are the wrong first move — the root cause is unauthenticated slot contention, not a missing ban list.

</InfoBox>

For the other intermittent deploy-verification trap — a curl assertion returning 000 now and then, and how to separate proxy egress from direct connections before attributing the failure — see [curl deploy assertions intermittently return 000](/blog/curl-deploy-assert-proxy-or-direct).

## FAQ

### Why does my deploy script's parallel ssh connections die with connection reset by peer?

The most common root cause in this shape is sshd's unauthenticated pool being exhausted: public brute-force scanning consumes `maxstartups` slots and legitimate connections get probabilistically dropped. Confirm with `beginning MaxStartups throttling` / `drop connection #N` in the auth log plus the "single connection fine, burst fails" distribution. ControlMaster multiplexing alone usually stabilizes the deploy.

### What is the difference between PerSourceMaxStartups and MaxStartups?

MaxStartups caps the global unauthenticated pool (default 10:30:100) regardless of source; PerSourceMaxStartups counts per source IP, and Ubuntu 8.9p1 backports it. `PerSourceMaxStartups 6` (below the global start=10) pins an abusive source to its own quota while leaving the global threshold alone — raising the global value would open the door for the scanners too.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
