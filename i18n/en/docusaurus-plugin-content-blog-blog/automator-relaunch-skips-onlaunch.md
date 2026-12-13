---
title: "Automator role switch never logs in? reLaunch skips onLaunch"
description: "reLaunch skips App.onLaunch, so the cached global token survives role switches — warm up with a must-fire request to trigger ensureLogin re-auth."
date: 2026-12-13
tags: [WeChat Miniprogram, E2E Testing]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Does miniprogram-automator reLaunch trigger app onLaunch?"
    a: "No. reLaunch is a page-stack API — it empties the stack and reruns page lifecycles only. App.onLaunch is cold-start, one-time logic, and disconnect/reconnect on the automator side touches just the debug protocol, never the miniprogram lifecycle. To rebuild global state, warm up with a must-fire request or cold-restart via cli quit."
  - q: "How do I switch login roles in miniprogram automation?"
    a: "Three steps: write the target role's login code into the wx.login stub, reLaunch to the target page, then let the page fire its first-screen request — the global fallback sees the stale token, re-auths with the new code, and only then do you assert role markers. Warming up beats cold restarts by an order of magnitude."
---

A multi-role walkthrough with miniprogram-automator: the owner's segment finishes, `reLaunch` heads back to home to switch to the staff role — and the page still renders owner data. The switch never took.

## TL;DR

`reLaunch` clears only the page stack and reruns page-level lifecycles; `App.onLaunch` is cold-start, one-time logic that never reruns — so the global login token cached on the app instance survives the switch. The fix is not restarting the app but warming up: after reLaunch, let the page fire one must-fire request; the global fallback (ensureLogin-style token validation that re-auths on failure) exchanges the new role's login code for a fresh token, and only then do you assert.

## Symptoms

1. The `wx.login` stub returns the staff code, reLaunch runs — the page still renders as the owner
2. Manually clearing cache and restarting in DevTools makes it right — which misleads the investigation toward "automator environment issue"
3. `miniProgram.disconnect()` plus reconnect changes nothing

## Root cause: reLaunch does not trigger onLaunch

Global login state lives on the app instance, initialized only at `App.onLaunch`; `reLaunch`'s scope is the page stack — empty it, rerun the target page's lifecycle, app-level hooks untouched. So "new login code + reLaunch" swaps the data source but not the cached stale token; requests still carry it, and role markers keep rendering the previous role. disconnect/connect is a debug-protocol action, equally blind to the miniprogram lifecycle.

## Fix

Warm up in three moves: swap the code, reLaunch, let a must-fire request trigger re-auth:

```ts
// ① switch role: inject the new role's login code
await mockLoginCode('staff');

// ② reLaunch to the target page
await miniProgram.reLaunch('/pages/home/index');

// ③ warm up: wait for the page's own first-screen request —
//    the global fallback (ensureLogin) sees the stale token, re-auths with the new code
const page = await miniProgram.currentPage();
await page.waitFor('.role-badge');

// ④ assert the role marker
const badge = await page.$('.role-badge');
expect(await badge.text()).toContain('Staff');
```

Step ③ is where it lives: the warm-up request must be a must-fire one (first-screen data, user profile — sent on every entry), not something a local cache can short-circuit, or the warm-up silently no-ops and the assertion finds nothing.

<InfoBox variant="warning" title="Caveats">

The only way to truly rebuild the app instance is a cold restart (`cli quit`, then launch automator again) — tens of seconds each time, so walkthroughs should use swap-code-plus-warm-up by default and reserve cold restarts for when warming up fails. Before asserting the role, confirm the warm-up landed by waiting on a first-screen element, never a fixed millisecond sleep — fixed waits flip randomly on CI machines. Sibling pieces in this series: [Automator input does nothing? Missing currentTarget dataset](/blog/automator-input-no-dataset) and [Automator screenshots show a map? The native layer stays up](/blog/automator-native-layer-screenshot).

</InfoBox>

## FAQ

### Does miniprogram-automator reLaunch trigger app onLaunch?

No. reLaunch is page-stack scoped; App.onLaunch runs once at cold start, and disconnect/reconnect is debug-protocol only. Two paths rebuild global state: a warm-up request that triggers the re-auth fallback (fast) or a cli quit cold restart (thorough but slow).

### How do I switch login roles in miniprogram automation?

Write the target role's code into the wx.login stub, reLaunch to the target page, then fire a must-fire request so the global fallback re-auths with the new code; assert role markers after. Treat the warm-up path as the default and cold restart as the fallback.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
