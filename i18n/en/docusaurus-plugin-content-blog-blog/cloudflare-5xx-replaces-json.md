---
title: "Cloudflare Swallows 5xx JSON? Map API Errors to 4xx Codes"
description: "Cloudflare's orange cloud turns origin 5xx responses into plain text 'error code: 5xx' — JSON dropped, 4xx passes through. Map API errors to 404/422/429."
date: 2026-12-09
tags: [Cloudflare, API, DevOps]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "What is a Cloudflare error code 5xx?"
    a: "It is Cloudflare's own plain-text error page, not your API's response — the origin's actual 5xx body never reaches the client. In our tests, 502 and 504 JSON bodies were replaced while 404 passed through untouched."
  - q: "How should an API behind Cloudflare return errors?"
    a: "Return business errors as 4xx — 404 for missing resources, 422 for validation failures, 429 for rate limits — and reserve 5xx for true infrastructure failures. Verified: 404 JSON passed through Cloudflare while 502/504 did not."
---

While verifying a self-built API behind a Cloudflare orange-cloud proxy, the origin returned a structured error JSON — and the client received a plain-text stub: `error code: 502`.

Ran into this while building [CCLee Server Sentinel](/docs/server-sentinel) — managed monitoring and backup assurance for Linux servers, covering performance, availability, security, and backups.

## TL;DR

Behind the orange cloud, Cloudflare replaces origin 5xx responses with a plain-text `error code: 5xx` page; the JSON never reaches the client. 4xx passes through untouched. Map all business error codes to 4xx (404/422/429) and reserve 5xx for real infrastructure failures.

## The Symptom

The API has proper error handling at the origin level: structured JSON with error codes and messages. But what `curl` receives is:

```text
error code: 502
```

`Content-Type` is `text/plain`, no JSON structure at all. Same with 504, same with 500 — the error response "stops being JSON" and the frontend can't parse the body.

## Root Cause: Cloudflare Replaces 5xx, Passes 4xx Through

This "API returns non-JSON" behavior is not in the application layer: the origin's nginx access log shows the JSON response was sent in full. The replacement happens at the Cloudflare proxy layer — for 5xx-class responses, the orange cloud overwrites the origin body with its own plain-text error page (`error code: 5xx`).

The asymmetry is the key finding: on the same endpoint, structured JSON for 502/504 was replaced, while structured JSON for 404 reached the client verbatim. 4xx passes; 5xx always gets swallowed.

## Fix: Map Business Errors to 4xx

Collapse all externally visible error codes of a self-built API into the 4xx range; stop exposing 5xx:

| Scenario | External status code |
|----------|---------------------|
| Resource not found | 404 |
| Validation failure | 422 |
| Rate limited | 429 |
| True infrastructure failure | 5xx (the plain-text error page is then semantically correct) |

After the mapping, the client always gets structured JSON for any business error; the only plain-text scenario left is real infrastructure failure — where a CDN error page is the right expression anyway.

### Verification: same endpoint, two codes

Two responses were constructed on the same endpoint: 502/504 produced the `error code: 5xx` plain text on the client; 404 produced the full JSON. The replacement boundary sits exactly on the 4xx/5xx divide, matching the origin log evidence.

<InfoBox variant="warning" title="Note">

To diagnose "the response was replaced", look at origin-side evidence (nginx access log) — never trust what the client received alone. CDN error-page replacement is a proxy-layer behavior; client retry logic cannot fix it. First determine who actually produced the response.

</InfoBox>

## FAQ

### What is a Cloudflare error code 5xx?

It is Cloudflare's own plain-text error page, not your API's response — the origin's actual 5xx body never reaches the client. In our tests, 502 and 504 JSON bodies were replaced while 404 passed through untouched.

### How should an API behind Cloudflare return errors?

Return business errors as 4xx — 404 for missing resources, 422 for validation failures, 429 for rate limits — and reserve 5xx for true infrastructure failures. Verified: 404 JSON passed through Cloudflare while 502/504 did not.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
