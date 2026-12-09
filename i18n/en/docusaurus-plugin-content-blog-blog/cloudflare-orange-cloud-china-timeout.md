---
title: "Cloudflare Orange Cloud Slows China Sites? Go Grey DNS"
description: "Orange cloud + China origin = both legs on congested international routes; grey DNS only cut TTFB from 50s to 60ms. dig shows 172.67/104.21 = orange cloud."
date: 2026-12-09
tags: [Cloudflare, DevOps, DNS]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Is Cloudflare blocked in China?"
    a: "Not blocked, but free-plan orange-cloud proxies have no in-country edge: client-to-CF-edge and CF-to-origin both cross congested international routes. Measured on an orange-clouded China-hosted site: 85% packet loss and 280ms RTT to the CF edge, page loads timing out — while the same origin reached directly over grey DNS responded in 60ms."
  - q: "Why is my site slow in China behind Cloudflare?"
    a: "If the origin is in China and the DNS record is proxied (orange cloud), every request crosses international links twice. Verify with dig: CF IP ranges (172.67.x.x / 104.21.x.x) mean orange cloud. The fix is switching that record to DNS only — measured TTFB dropped from 50 seconds to 60ms the same day."
  - q: "How do I switch a DNS record to DNS only?"
    a: "In the Cloudflare dashboard, edit the DNS record and toggle Proxy status from Proxied to DNS only. Account-level API tokens typically lack DNS record write permission, so this is a manual step. Prerequisites: the origin needs its own TLS certificate and must tolerate direct public exposure."
---

A subdomain behind Cloudflare's orange cloud was unusable from China: every page navigation timed out, public `/health` took 5–50 seconds to first byte with sporadic 520s. The first investigation round went deep into the server — CPU, memory, processes, nginx. All healthy.

Hit while building [CCLee Server Sentinel](/docs/server-sentinel) — managed monitoring and backup assurance for Linux servers, where site availability is a core tracked metric.

## TL;DR

Orange cloud + China origin = client→CF edge and CF→origin both cross congested international routes; China access degrades catastrophically. Entry point: `dig +short` for CF IP ranges (172.67/104.21), then compare packet loss between CF edge and origin. Fix: switch that DNS record to grey cloud (DNS only) — measured TTFB dropped from ~50s to 60ms the same day.

## The Symptom: Site Dead, Origin Healthy

The 2026-11-21 readings:

- From China, every navigation on the orange-clouded subdomain timed out
- Public `/health` TTFB 5–50s with intermittent 520s
- Same moment: origin ping 0% loss at 17ms RTT, local API responding in 3ms
- nginx access log showed intermittent flapping: 499 (client gave up) alternating with instant 304s

"Slow from China," "intermittent timeouts," "loads sometimes" — one shape, catastrophic jitter rather than a hard outage.

## The Wrong Turn: Auditing the Server First

Round one assumed a slow server: load, memory, slow queries, process counts — all green. Round two finally looked at DNS: `dig +short` returned 172.67/104.21 ranges — Cloudflare proxy IPs, not the origin IP. The direction was wrong from the start: the slowness was never on the origin; it was in the links.

## Root Cause: Two International Legs in Series

Free-plan Cloudflare has no in-country edges. With the orange cloud on, the path is:

1. China client → CF edge node: international route — measured 85% packet loss, 280ms RTT during congestion
2. CF edge → China origin (backhaul): a second international route

Two congested legs in series. The controlled evidence: sibling domains already on grey DNS resolving straight to the origin (8.129.229.155) loaded normally from China — same origin, only the cloud color differed.

## Fix: Grey Cloud (DNS only) for That Record

In the CF dashboard, flip that subdomain's DNS record from Proxied to DNS only; resolution falls back to the origin IP. Two prerequisites:

- The origin already holds its own TLS certificate (a Let's Encrypt wildcard), independent of CF edge certs
- The origin tolerates direct public exposure (no more CF DDoS shielding) — an acceptable trade for a self-built site's traffic scale

Note that account-level API tokens lack DNS record write permission — the flip is a manual dashboard step. Same-day retest: TTFB from 50-second scale to 60ms; both affected subdomains (one to an Aliyun origin, one to a Tencent Cloud origin) fully recovered.

<InfoBox variant="warning" title="Note">

Grey cloud exposes the origin IP publicly and drops CF's protection — fine for a self-built site, wrong for workloads that need origin shielding or DDoS defense. And this conclusion targets the "orange cloud + China origin" pairing specifically; with an overseas origin, the orange cloud is often the right call. Don't misapply the direction.

</InfoBox>

Another Cloudflare proxy-layer trap: origin 5xx responses get replaced with plain-text error pages and structured JSON never reaches the client — map API errors to 4xx codes, see [Cloudflare Swallows 5xx JSON? Map API Errors to 4xx Codes](/blog/cloudflare-5xx-replaces-json).

## FAQ

### Is Cloudflare blocked in China?

Not blocked, but free-plan orange-cloud proxies have no in-country edge: client-to-CF-edge and CF-to-origin both cross congested international routes. Measured on an orange-clouded China-hosted site: 85% packet loss and 280ms RTT to the CF edge, page loads timing out — while the same origin reached directly over grey DNS responded in 60ms.

### Why is my site slow in China behind Cloudflare?

If the origin is in China and the DNS record is proxied (orange cloud), every request crosses international links twice. Verify with dig: CF IP ranges (172.67.x.x / 104.21.x.x) mean orange cloud. The fix is switching that record to DNS only — measured TTFB dropped from 50 seconds to 60ms the same day.

### How do I switch a DNS record to DNS only?

In the Cloudflare dashboard, edit the DNS record and toggle Proxy status from Proxied to DNS only. Account-level API tokens typically lack DNS record write permission, so this is a manual step. Prerequisites: the origin needs its own TLS certificate and must tolerate direct public exposure.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
