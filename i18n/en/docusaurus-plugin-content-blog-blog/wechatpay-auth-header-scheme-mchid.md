---
title: "WeChat Pay v3 keeps 401 despite valid keys? Header scheme"
description: "Scheme must be WECHATPAY2-SHA256-RSA2048 not SHA256withRSA, header must carry mchid; missing Accept-Language yields 406. A green mock is not proof."
date: 2026-12-13
tags: [WeChat Pay, Node.js, API]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "What is the WeChat Pay v3 Authorization header format?"
    a: "WECHATPAY2-SHA256-RSA2048 mchid=\"merchant id\",nonce_str=\"random\",timestamp=\"unix seconds\",serial_no=\"cert serial\",signature=\"signature\". All five fields are mandatory, and the scheme token must be exactly WECHATPAY2-SHA256-RSA2048 — writing the certificate-tool label SHA256withRSA there fails with 401."
  - q: "How do I debug WeChat Pay 401 signature errors?"
    a: "Check in construction order: the scheme token, that mchid is present in the header, that serial_no matches the currently valid certificate, the newline-joined signature string order, and that the body used for signing is byte-identical to the sent body. A 406 Not Acceptable is a separate issue: missing Accept-Language header."
---

A Node.js service talking to WeChat Pay API v3 directly (orders, queries, shipping-info upload) with a hand-rolled Authorization header. Local mocks ran all green; the real gateway returned 401, and after fixing the signature a 406 appeared in its place.

## TL;DR

Three construction points, any one wrong gets the request rejected: ① the Authorization scheme must be the fixed token `WECHATPAY2-SHA256-RSA2048` — the `SHA256withRSA` shown by certificate tools is an algorithm label, not the scheme; ② the header must carry `mchid`; ③ a request without `Accept-Language` gets `406` from the real gateway. The deeper lesson: mock going all green only proves the mock agrees with the code, not that the protocol is right — rerun the full suite against production after every certificate rotation.

## Symptoms

1. Local mock regression fully green; the real gateway answers `401 SIGN_ERROR`
2. Field-by-field signature fixes clear the 401; `406 Not Acceptable` appears instead
3. The same code needed the regression suite expanded from 66 to 110 cases before it went green again after a certificate rotation — every rotation is a full-rerun trigger

## Root cause: three Authorization elements misconstructed

**The scheme token.** The v3 Authorization header looks like:

```
WECHATPAY2-SHA256-RSA2048 mchid="1900xxxx",nonce_str="xxx",timestamp="17xx",serial_no="xxx",signature="xxx"
```

The scheme is the fixed token `WECHATPAY2-SHA256-RSA2048`. `SHA256withRSA` — as printed by signing tools — is the Java/OpenSSL algorithm name; pasting it into the scheme slot makes the gateway reject the request, and it is the most common 401 source.

**mchid must be in the header.** The gateway locates the merchant and its certificate by the header's mchid to verify the signature; without the field there is nothing to verify against — 401 again.

**Accept-Language.** A protocol header unrelated to signing: missing it, the real gateway answers 406. Mocks rarely validate it, so the stub goes green while production fails — the two errors surface together only against the real environment.

## Fix

Self-check the header construction in this order:

```ts
const auth =
  `WECHATPAY2-SHA256-RSA2048 ` +                       // ① scheme token, not SHA256withRSA
  `mchid="${mchid}",` +                                // ② merchant id must be present
  `nonce_str="${nonce}",` +
  `timestamp="${ts}",` +
  `serial_no="${serialNo}",` +
  `signature="${signature}"`;

const headers = {
  Authorization: auth,
  "Accept-Language": "en",                             // ③ missing → 406 from the real gateway
  "Content-Type": "application/json",
};
```

Debug order: scheme and mchid first (spelling errors, instant fix), then serial_no and the signature-string assembly (post-rotation hotspot), then Accept-Language (406, check separately).

<InfoBox variant="warning" title="Caveats">

A green mock is a false-negative hotspot: the stub covers "how the code is written", not "how the protocol demands". Anything touching signatures, certificates or protocol headers must be run once against the real environment after mocks pass, and full regression must be bound to certificate rotation — this rotation needed the suite grown from 66 to 110 cases to go green again. Canonical-string signing is a family of problems: the COS presigned-URL mismatch where the bucket hides in the Host is the same shape — see [COS presigned upload keeps 403? Signature path has no bucket](/blog/cos-presigned-virtual-host-bucket).

</InfoBox>

## FAQ

### What is the WeChat Pay v3 Authorization header format?

`WECHATPAY2-SHA256-RSA2048 mchid="merchant id",nonce_str="random",timestamp="unix seconds",serial_no="cert serial",signature="signature"`. The scheme must be that fixed token and all five fields are mandatory — mchid missing means verification cannot even start.

### How do I debug WeChat Pay 401 signature errors?

Check in construction order: the scheme token spelling, mchid presence, serial_no against the currently valid certificate, the signature string's newline-joined order, and byte-identity between the signed body and the sent body. For 406, check Accept-Language separately. After a certificate rotation, a stale serial_no is the hottest lead.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
