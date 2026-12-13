---
title: "Node fetch fails on some localhost ports? undici blocklist"
description: "Binding looks fine yet fetch to 127.0.0.1:4190 always fails with cause bad port — 4190 (ManageSieve) sits on undici's browser blocklist; neighbors work."
date: 2026-12-13
tags: [Node.js, undici]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Why does Node fetch say cause: bad port?"
    a: "Node's fetch is built on undici, which ports Chrome's secure-port blocklist: ports like 4190 (ManageSieve), 5060 (SIP) and 69 (TFTP) are refused for any scheme, including localhost. The server is fine — pick a port off the blocklist instead of debugging the network stack."
  - q: "Which localhost ports does Node fetch block?"
    a: "The full list lives in undici's source (lib/core/util.js) and includes many well-known service ports — 22 (SSH), 25 (SMTP), 465/587, 5060 (SIP), plus legacy ones like 69 (TFTP) — while ports like Redis's 6379 are not on it. The list changes between Node versions, so the fastest field check is a neighbor probe: if 4191 works while 4190 fails with identical code, you hit the blocklist."
---

In a Node.js project's integration test setup, a mock service bound to `127.0.0.1:4190` — every `fetch()` against it failed instantly with a network-level error, while the exact same code worked fine on other ports.

## TL;DR

`fetch()` in Node.js is undici, and undici ports Chrome's "secure context port" blocklist — ports historically associated with plaintext protocols (4190 = ManageSieve among them) are refused for any scheme, including `127.0.0.1`. No environment variable opts out. The fix is unglamorous: don't pick blocked ports for mock services — read undici's blocklist, choose a free port outside it, or just probe a neighbor (4191) to confirm.

## Symptoms

The diagnostic chain looked completely normal, then fetch failed anyway:

```sh
lsof -iTCP:4190 -sTCP:LISTEN    # the mock is listening
curl http://127.0.0.1:4190/health  # curl works fine
```

```ts
await fetch("http://127.0.0.1:4190/health");
// TypeError: fetch failed
//   cause: Error: bad port   ← the tell
```

The asymmetry is the fingerprint: curl succeeds, fetch fails instantly (no timeout, no ECONNREFUSED), and the failure cause reads `bad port`. The same script against `127.0.0.1:4191` works.

## Root cause: undici inherits the browser port blocklist

Node's built-in `fetch` is undici, and undici ports the browser rule "block insecure scheme ports historically used by plaintext services" — 4190 (ManageSieve), 5060 (SIP), 69 (TFTP) and dozens more — regardless of scheme or destination, including localhost. curl and the OS TCP stack don't know this list, so server-side evidence all reads healthy while fetch alone refuses.

That explains two deceptive details: the error is instantaneous (the check happens before any connection attempt), and "localhost should be exempt" intuition is simply wrong — the blocklist applies to localhost too.

## Fix

1. Read the blocklist before choosing mock ports — undici keeps it in `lib/core/util.js` in the Node source (or undici's repo)
2. Pick a port outside the list. Empirically for this case: 4190 fails, 4191 works — the mock default moved to 4191
3. When a failing port is suspected, probe a neighbor: failure on X plus success on X+1 with identical code is the blocklist fingerprint

<InfoBox variant="warning" title="Caveats">

The blocklist is not configurable from Node — no env var or fetch option disables it, so don't burn time searching for an opt-out; change the port. The list also shifts between Node versions as undici updates, so a port that worked last year can start failing after an upgrade — pin the port after checking, and keep proxy-related localhost fetch failures in mind too: [Node fetch on WSL2: proxy env not picked up](/blog/nodejs-fetch-wsl2-proxy-not-working).

</InfoBox>

## FAQ

### Why does Node fetch say cause: bad port?

undici ports Chrome's secure-port blocklist and refuses ports like 4190 (ManageSieve), 5060 (SIP) or 69 (TFTP) for any scheme, localhost included — the check happens client-side before any connection. The server is healthy; pick an unlisted port.

### Which localhost ports does Node fetch block?

The full list lives in undici's source (`lib/core/util.js`) and shifts between Node versions. A quick field test: run identical code against the suspected port and its neighbor — instant failure on one and success on the other is the blocklist fingerprint.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
