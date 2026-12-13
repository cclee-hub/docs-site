---
title: "COS presigned upload keeps 403? Signature path has no bucket"
description: "Virtual-host domains put the bucket in the Host: signature UrlPart is /<key> only and host must be signed; path checks with /<bucket>/ reject own URLs."
date: 2026-12-13
tags: [Tencent Cloud, COS, Signature]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Why does my COS presigned URL return 403 SignatureDoesNotMatch?"
    a: "With virtual-host style domains (bucket.region.myqcloud.com), the bucket is part of the Host — the signed UrlPart must be only /<objectKey>, with no /<bucket>/ prefix, and the host header must be in the signed header list. Signing a path that includes the bucket name produces a string-to-sign that cannot match the server's."
  - q: "What does COS q-header-list include for presigned uploads?"
    a: "Every header your signature actually covers. For a minimal PUT upload, sign just host (plus content-length/content-type if you require them client-side). The q-header-list parameter lists them lowercase, and the same set must appear in the request — a header signed on one side but missing on the other breaks the match."
---

In a Node.js backend signing COS (Tencent Cloud Object Storage) upload URLs for a miniprogram client, uploads via the presigned URL kept returning `403 SignatureDoesNotMatch` — while the exact same signature code worked against XML API endpoints of a different path style.

## TL;DR

The defect lives in two places at once: ① with virtual-host style domains the bucket name is part of the Host — the signed UrlPart is only `/<objectKey>` with **no bucket prefix**, and the `host` header must be in `q-header-list`; ② any validator on the app side that assumed path-style URLs (`/<bucket>/<key>`) rejected the app's own correct URLs. Fix: build the string-to-sign from the host-only path and sign `host`; make validators parse the virtual-host form.

## Symptoms

1. Client PUT to `https://<bucket>.cos.<region>.myqcloud.com/<objectKey>` → 403 `SignatureDoesNotMatch`
2. The same key signature logic, tested against a path-style endpoint, matches
3. App-side URL validation (regex `startsWith('/<bucket>/')`) rejects URLs that COS itself accepts — a second, opposite-direction failure

Two failure modes from one root: the signature contract changed shape when the domain style changed, and code on both sides of the request still assumed the old shape.

## Root cause: two sources of the presigned 403

COS virtual-host domains embed the bucket in the hostname: `<bucket>.cos.<region>.myqcloud.com`. In the COS signature scheme the UrlPart is "path of the request URI" — which, under virtual-host style, contains only the object key. Prepending `/<bucket>/` signs a resource string the server never computes, so the match fails. The `host` header participates in the signature (via `q-header-list`), which is precisely where the bucket "hides" on the server side.

Detour: the first hypothesis was clock skew (a classic 403 cause) and the second was a wrong secret key — both checked and discarded before comparing the canonical request line by line.

## Fix

The working TS implementation, reduced to the essentials:

```ts
function cosPresign(
  bucketHost: string,       // "<bucket>.cos.<region>.myqcloud.com" — bucket lives here
  objectKey: string,
  method = "put",
): string {
  const now = Math.floor(Date.now() / 1000);
  const keyTime = `${now - 60};${now + 600}`;
  const signKey = crypto
    .createHmac("sha1", secretKey)
    .update(keyTime)
    .digest("hex")
    .toLowerCase();

  // virtual-host style: UrlPart is /<objectKey> ONLY — no /<bucket>/ prefix
  const urlPart = `/${objectKey}`;
  const formatString = [
    method.toLowerCase(),
    urlPart,
    "",                       // params
    `host=${bucketHost}\n`,   // headers — host only, bucket travels here
  ].join("\n");
  const stringToSign = [
    "sha1", keyTime,
    crypto.createHash("sha1").update(formatString).digest("hex"),
    "",
  ].join("\n");
  const signature = crypto
    .createHmac("sha1", signKey)
    .update(stringToSign)
    .digest("hex")
    .toLowerCase();

  const params = new URLSearchParams({
    "q-sign-algorithm": "sha1",
    "q-ak": secretId,
    "q-sign-time": keyTime,
    "q-key-time": keyTime,
    "q-header-list": "host",          // must match the signed header set
    "q-url-param-list": "",
    "q-signature": signature,
  });
  return `https://${bucketHost}/${objectKey}?${params}`;
}
```

And on the app side, validate the URL the way COS does — bucket in the host, not in the path:

```ts
// before (wrong for virtual-host style): url.pathname.startsWith(`/${bucket}/`)
const { hostname, pathname } = new URL(url);
assert(hostname.startsWith(`${bucket}.cos.`));   // bucket check via Host
assert(pathname === `/${objectKey}`);            // path is the key alone
```

<InfoBox variant="warning" title="Caveats">

The rule generalizes: signature schemes are computed over a canonical view of the request, and every URL style change (path-style ↔ virtual-host) changes that view — recheck UrlPart, header list and parameter list after any domain change, don't assume signature code is domain-agnostic. Keep signing and validation logic in one module so the two sides can't drift; for the CLI-side handling of the same buckets, see [COSCLI v1 cp/rm/sync on lhcosh buckets](/blog/coscli-v1-cp-rm-sync-lhcos).

</InfoBox>

## FAQ

### Why does my COS presigned URL return 403 SignatureDoesNotMatch?

Under virtual-host style the server canonicalizes the request as `host + /<objectKey>` — the bucket is inside the Host. If your signature's UrlPart includes `/<bucket>/`, or `host` is missing from `q-header-list`, the string-to-sign differs from the server's and the match fails. Sign the key-only path with `host` in the header list.

### What does COS q-header-list include for presigned uploads?

Exactly the headers your signature covers, lowercase and comma-separated. A minimal PUT signs `host` only; adding content-type or content-length to the client's required headers means adding them to `q-header-list` too. Any header present on one side and absent on the other breaks the match.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
