---
title: "Automator screenshots show a map? The native layer stays up"
description: "chooseLocation opens a native layer outside the page stack — reLaunch and disconnect cannot close it; schedule native segments last or cold-restart DevTools."
date: 2026-12-13
tags: [WeChat Miniprogram, WeChat DevTools, E2E Testing]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "How do I close the wx.chooseLocation native page?"
    a: "You don't — it is a native map layer, not a page in the miniprogram stack, so reLaunch, navigateBack and automator disconnect all leave it untouched; only a manual back or a cold restart removes it. In automation the way that actually works is cli quit followed by a fresh automator launch, restarting DevTools entirely."
  - q: "Why are automator screenshots inconsistent with the page?"
    a: "First check whether a native layer is up (chooseLocation, chooseMedia and friends): it renders above the web layer, so miniprogram-side assertions and screenshots are all distorted. Schedule native-layer segments last, or cold-restart DevTools after the native step and rebuild the scene."
---

The walkthrough reaches the address-picking step and calls `wx.chooseLocation`. Every screenshot after that is a map — `reLaunch` back to home, `disconnect` and reconnect, all tried; the map layer does not move, and a dozen downstream segments are wasted.

## TL;DR

`wx.chooseLocation` opens a **native map layer**: it lives outside the miniprogram page stack, and `reLaunch` manages only the stack while `disconnect` manages only the debug protocol connection — neither can close it, so it stays painted over every screenshot. Two fixes: ① schedule native-layer segments at the **end** of the walkthrough, run them last and discard the session; ② when later segments are unavoidable, `cli quit` to cold-restart DevTools and relaunch automator — the whole app instance resets and the native layer dies with the process.

## Symptoms

1. After the `chooseLocation` step, every `miniProgram.screenshot()` shows the map
2. `reLaunch('/pages/home/index')` succeeds — the screenshot is still the map
3. `disconnect()` plus `connect()` — the map is still there
4. The only working recovery is clicking the map away manually in DevTools — unreachable from automation, because the native layer is not in automator's page tree

## Root cause: chooseLocation's native layer answers to no page stack

The miniprogram page stack manages web-rendered pages only; capabilities like `chooseLocation` and `chooseMedia` are carried by client-native components rendered above the web layer. Automator's API surface — reLaunch, page, element — all act on the web layer; no API reaches the native layer. So "close the native layer from automation" has no solution under the current API set, only workarounds: don't let it block (scheduling) or start over wholesale (cold restart).

## Fix

**Option one (preferred): schedule around it.** Put native-layer segments last:

```ts
// walkthrough schedule: native-layer segment at the tail
segments: [
  { name: 'home-products-cart', pages: [...] },
  { name: 'orders-forms', pages: [...] },
  { name: 'address picking (native layer, last)', pages: [...] },   // runs last
]
```

**Option two: cold restart.** When the native step must run early (say, downstream segments need the address it produced), restart after it:

```sh
# embedded in the walkthrough script: kill DevTools, relaunch
cli quit
cli auto --project /path/to/miniprogram --auto-port 9420
```

```ts
const miniProgram = await automator.connect({ wsEndpoint: 'ws://localhost:9420' });
// a fresh app instance; the native layer vanished with the process
```

<InfoBox variant="warning" title="Caveats">

A cold restart discards everything in the automator session — login state, injected mocks, the page stack — so rebuilding the precondition is the real cost of option two, not the restart itself; schedule around the native layer whenever possible. The native-layer family is bigger than chooseLocation: chooseMedia and chooseAddress open native surfaces too, and scheduling should tail all of them. A sibling environment-gap case: [Automator role switch never logs in? reLaunch skips onLaunch](/blog/automator-relaunch-skips-onlaunch).

</InfoBox>

## FAQ

### How do I close the wx.chooseLocation native page?

It is not a page — it is a native map layer outside the page stack, so reLaunch, navigateBack and automator disconnect cannot touch it. A manual back works for users; in automation, cli quit followed by a fresh automator launch restarts DevTools entirely and the layer dies with the process.

### Why are automator screenshots inconsistent with the page?

Check for a native layer first (chooseLocation, chooseMedia, chooseAddress). It renders above the web layer, so miniprogram-side assertions and screenshots are all distorted while it is up. Schedule native-layer segments last, or cold-restart DevTools after them and rebuild the scene before continuing.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
