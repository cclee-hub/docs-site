---
title: "Automator input does nothing? Missing currentTarget dataset"
description: "element.input() fires a synthetic event: currentTarget.dataset is undefined, handlers return silently — bypass with page.setData, then tap submit."
date: 2026-12-13
tags: [WeChat Miniprogram, E2E Testing, Bug Fix]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Why does miniprogram-automator input have no effect?"
    a: "Check whether the input handler reads params from currentTarget.dataset: automator fires a synthetic event with no real touch context, so dataset is undefined and the handler's guard returns early — silent, no error, no value. Bypass the event chain: inject form values with page.setData, then tap the submit button."
  - q: "What is the difference between currentTarget and target dataset?"
    a: "currentTarget is the node the handler is bound to; target is the node that actually fired the event — they differ when events bubble. Under synthetic automator events both can lack the business dataset, because injection skips the real touch pipeline; handlers depending on dataset should take explicit params or be bypassed via setData."
---

The walkthrough fills a form field with `element.input('John')`: no error, no exception — and on submit every field is empty. The input vanished into a black hole.

## TL;DR

`automator`'s `element.input()` fires a **synthetic event**: no real touch context, so `event.currentTarget.dataset` is `undefined`. Any input handler that opens by reading the field name from `currentTarget.dataset` hits its guard and returns early — "input does nothing" is a silent early return, not a failed input. Fix: bypass the event chain in walkthroughs, inject form values straight with `page.setData`, then trigger submit and assert.

## Symptoms

1. `await element.input('John')` resolves without error
2. Submit reports the fields empty — the values never reached data
3. Typing manually in the simulator works fine; only the automator path fails

## Root cause: synthetic events carry no currentTarget.dataset

The handler in question:

```ts
onInput(e: WechatMiniprogram.Input) {
  const field = e.currentTarget.dataset.field;   // undefined under synthetic events
  if (!field) return;                            // silent early return ← "no reaction"
  this.setData({ [field]: e.detail.value });
}
```

Real input flows through the touch pipeline, and `currentTarget` carries the node's `data-field`; the synthetic event automator injects skips that pipeline entirely, leaving node context empty. The `if (!field) return` guard is good defense in production, but it turns the automation-path failure into silence — no error, no value, nothing to observe from either side.

## Fix

Bypass the event chain on the walkthrough side; inject data directly, then walk the submit path:

```ts
const page = await miniProgram.currentPage();
await page.setData({ form: { ...page.data().form, name: 'John' } });
// tap submit; assertions continue through normal interaction
await (await page.$('.submit-btn')).tap();
```

To make page code automation-friendly, replace the dataset dependency with explicit params:

```xml
<input data-field="name" bindinput="onNameInput" />
```

```ts
onNameInput(e: WechatMiniprogram.Input) {
  // the handler knows its field; no dependence on e.currentTarget.dataset
  this.setData({ 'form.name': e.detail.value });
}
```

<InfoBox variant="warning" title="Caveats">

This is not just an automation-compatibility issue but a page-code fragility: a typo'd dataset key (`data-feild` instead of `data-field`) produces the same silent early return. Guards like this should at least `console.warn` a line — "couldn't read the param" should never be a no-op. A sibling environment-gap case: [Automator role switch never logs in? reLaunch skips onLaunch](/blog/automator-relaunch-skips-onlaunch).

</InfoBox>

## FAQ

### Why does miniprogram-automator input have no effect?

Check whether the handler reads params from currentTarget.dataset — under synthetic events it is undefined, and the guard returns early. Two fixes: inject form values via page.setData in the walkthrough, or rework the page code to take explicit params so both real and synthetic triggers work.

### What is the difference between currentTarget and target dataset?

currentTarget is the bound node, target the node that actually fired — they diverge under bubbling. Synthetic automator events skip the touch pipeline, so both can lack the business dataset; dataset-dependent handlers should switch to explicit params or be bypassed with setData in walkthroughs.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
