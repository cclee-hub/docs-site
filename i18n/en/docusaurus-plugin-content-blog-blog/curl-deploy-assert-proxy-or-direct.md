---
title: "curl Deploy Checks Give 000? Compare Proxy vs Direct First"
description: "curl sends public domains via proxy — deploy checks see intermittent 000; --noproxy '*' is stable for China origins but hangs on Vercel. Route by hosting."
date: 2026-12-09
tags: [curl, DevOps, Deployment]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Why does curl return 000?"
    a: "000 is not an HTTP status — it means the connection layer failed and the server returned nothing: proxy unreachable, DNS failure, or connection refused. In one deploy-verification loop, curl returned 000 three times, then 200, with no change on the origin; the proxy exit was flapping."
  - q: "How do I bypass a proxy with curl?"
    a: "Pass --noproxy '*' to ignore all proxy environment variables, or use --resolve host:port:IP to pin the origin IP. Direct connections were stable for China-hosted origins but hung for over 120 seconds against a Vercel-hosted domain — route checks by hosting location."
---

A post-deploy health check loop against a public site returned `000` three times in a row, then 200 — same URL, same minute, zero changes shipped. First instinct: the origin is flapping.

Hit while building [CCLee Server Sentinel](/docs/server-sentinel) — managed monitoring and backup assurance for Linux servers, covering performance, availability, security, and backups.

## TL;DR

Local `curl` sends public domains through a proxy exit (127.0.0.1:7897); when assertion readings look wrong, recheck direct with `--noproxy '*'` before blaming the origin. But direct rechecks only work for China-hosted origins — international hosting (Vercel) hangs on direct connections for over 120 seconds and needs the proxy. Route assertions by hosting location.

## The Symptom: 000 and 200 Alternating

The reading pattern in the deploy-verification loop was intermittent:

- Three consecutive `000` responses (connection-layer failure, zero bytes received), then a `200`
- Re-running in a different window: sometimes all 200, sometimes 000 again
- Other domains fine at the same moment — only this one misbehaving

000 is not an HTTP status; it's curl's placeholder for connection-layer failure — proxy down, DNS failure, or refused connection. Sibling variants: `curl: (7) Failed to connect` and read timeouts.

## The Wrong Turn: Blaming the Origin First

The first round of diagnosis pointed entirely at the origin: service restart? Process flap? Load spike? Almost rolled back the deploy over it. The realization came late: when readings look wrong, the first question is which path the probe itself took — **the collector may be the unreliable party**.

## Root Cause: Public Domains Ride the Proxy Exit

The local shell config only exempts intranet ranges and one whitelist domain from proxying; every public domain goes out through the proxy exit. The probe's real path is: local machine → local proxy (127.0.0.1:7897) → proxy exit → target site. When the proxy exit flaps, curl reports 000 — **the origin may have been healthy the whole time**.

The controlled test split the variables: `--noproxy '*'` direct to the origin returned stable 200s in the same loop. The problem locked onto the proxy path, not the origin.

## Fix: Route Assertions by Hosting Location

Direct rechecks have a boundary, learned on 2026-12-04 during another deploy verification: **they only work for China-hosted origins**. An internationally hosted domain (aidevhub.ai on Vercel) hung past 120 seconds on direct connection, while the proxy exit was stable. So the rule is not "always go direct" — route by hosting:

| Target hosting | Assertion path |
|---|---|
| China origin | `--noproxy '*'` direct (or `--resolve` to the origin IP) |
| International (Vercel/CF etc.) | default proxy exit |

When deploy health checks or production readings look anomalous: proxy/direct comparison first, attribution second.

<InfoBox variant="warning" title="Note">

Never attribute from a single anomalous reading. For connection-layer failures like 000/timeout, confirm the collector's path (proxy vs direct) before touching the origin story — and conversely, a direct connection hanging on international hosting doesn't mean the origin died. When the link shape changes, the recheck method changes with it.

</InfoBox>

The same "distrust the collector first" family includes silent failures: psql statement errors that exit 0 with empty output, so downstream reads failure as "no rows" — see [psql Fails Silently With Exit Code 0? Add ON_ERROR_STOP](/blog/psql-silent-error-exit-0).

## FAQ

### Why does curl return 000?

000 is not an HTTP status — it means the connection layer failed and the server returned nothing: proxy unreachable, DNS failure, or connection refused. In one deploy-verification loop, curl returned 000 three times, then 200, with no change on the origin; the proxy exit was flapping.

### How do I bypass a proxy with curl?

Pass --noproxy '*' to ignore all proxy environment variables, or use --resolve host:port:IP to pin the origin IP. Direct connections were stable for China-hosted origins but hung for over 120 seconds against a Vercel-hosted domain — route checks by hosting location.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
