---
title: "Miniprogram blank page: wx:else with wx:for breaks the build"
description: "A WXML node with both wx:for and wx:else breaks the build: blank page plus a misleading route is not defined error — wrap the else branch in a block."
date: 2026-12-13
tags: [WeChat Miniprogram, WXML, Bug Fix]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "How do I fix WXML compile errors in WeChat DevTools?"
    a: "Read the first error in the DevTools console and jump to the file and line it names. Common sources: mutually exclusive directives on one node (wx:for sharing a node with wx:else), unclosed tags, expressions referencing undefined variables. For the directive conflict, wrap one branch in a block element."
  - q: "Can wx:for and wx:else share one node?"
    a: "No. wx:else means 'render when the preceding conditional branches all fail' and depends on pairing with a preceding wx:if; on a wx:for node the semantics collide, and some toolchain versions fail to compile outright. Wrap the empty-state branch in a block so each node carries one directive."
---

A miniprogram list page needed an empty-state branch — and `wx:else` got slapped onto the same view as `wx:for`. The tools compiled without a word; opening the page gave a blank screen and one irrelevant console line: `ReferenceError: route is not defined`.

## TL;DR

A node carrying both `wx:for` and `wx:else` breaks compilation under WeChat DevTools 2.02.2608080 + base library 3.8.12: the page renders blank and the console reports `ReferenceError: route is not defined` — error text with nothing to do with the root cause, pure misdirection. The fix is a one-line structural change: wrap the `wx:else` branch in a `block` so the mutually exclusive directives live on separate nodes.

## Symptoms

The broken form (empty-state intent hanging directly on the list node):

```xml
<view wx:for="{{list}}" wx:key="id" wx:else>...</view>
```

Three symptoms stack:

1. No error at compile time; the page is blank on open
2. The console reports `ReferenceError: route is not defined` — the project contains no `route` reference at all
3. Searching the codebase for "route" finds nothing suspicious, pulling the investigation sideways

## Root cause: wx:else and wx:for on one node

`wx:else` means "render when the preceding conditional branches all fail" — it depends on pairing with a preceding `wx:if`. `wx:for` turns the node into a loop body. On one node the semantics collide, and under this toolchain combination the compiled output is corrupted — at runtime the generated page route implementation is missing, hence `route is not defined`. The error is a downstream symptom of broken compilation, not an independent bug.

## Fix

Wrap it in a `block` so the loop and the exclusive branch each get their own node:

```xml
<block wx:if="{{list.length > 0}}">
  <view wx:for="{{list}}" wx:key="id">...</view>
</block>
<block wx:else>
  <view class="empty">No data yet</view>
</block>
```

Compilation recovers immediately. Sweep existing code with one regex: any node whose opening tag carries both `wx:for` and `wx:else` (or `wx:elif`) needs the same split.

<InfoBox variant="warning" title="Caveats">

The compiler does not reject the pattern, and the breakage only exposes under the same toolchain / base-library combination as this case — behavior may differ after upgrades or on other machines, so "it doesn't error on my setup" is not a safety argument. Also, WXML compile failures routinely report text unrelated to the root cause (the route error here is one); investigate the recent structural diff first and trust the error text second. A sibling "the error message lies" case in miniprograms: [wx.request returns [object Object]? A promise-wrapping problem](/blog/wx-promise-wrapper-object-object).

</InfoBox>

## FAQ

### How do I fix WXML compile errors in WeChat DevTools?

Read the first console error and open the file and line it names. Frequent sources: mutually exclusive directives on one node (wx:for with wx:else), unclosed tags, expressions referencing undefined variables. For the directive conflict, wrap one branch in a block; if the error text still points somewhere strange afterward, review the most recent structural changes.

### Can wx:for and wx:else share one node?

No. wx:else depends on pairing with a preceding wx:if, and on a wx:for node the semantics collide — under certain toolchain versions compilation breaks outright (blank page plus unrelated errors). Wrap the empty-state branch in a block, or rewrite it as an independent wx:if list.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
