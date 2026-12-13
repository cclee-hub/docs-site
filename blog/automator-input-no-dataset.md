---
title: "automator input 填了没反应？合成事件缺 currentTarget.dataset"
description: "automator.input 触发的是合成事件，没有 currentTarget.dataset，依赖 dataset 取参的 input 处理器拿到 undefined 直接早退；绕过事件，直接 page.setData 注入。"
date: 2026-12-13
tags: [微信小程序, 自动化测试, Bug修复]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "miniprogram-automator input 没生效怎么办？"
    a: "先看 input 处理器是否从 currentTarget.dataset 取参：automator 注入的是合成事件，不带真实触摸上下文，dataset 为 undefined，处理器常在开头守卫处提前 return，表现为「填了没反应」。绕过事件链，直接 page.setData 注入表单值再触发提交动作即可。"
  - q: "currentTarget 和 target 的 dataset 有什么区别？"
    a: "currentTarget 是事件绑定所在的节点，target 是实际被点击/输入的节点——冒泡场景下两者不同。自动化合成事件里两者都可能缺业务侧挂的 dataset，因为注入不经过真实触摸管线；依赖 dataset 的处理器在走查里要么改成 data 显式传参，要么 setData 绕过。"
---

走查脚本用 `element.input('张三')` 往表单里填值：不报错、无异常，但提交时字段全空——输入像是进了黑洞。

## TL;DR

`automator` 的 `element.input()` 触发的是合成事件：没有真实触摸上下文，`event.currentTarget.dataset` 是 `undefined`。凡是开头就用 `currentTarget.dataset` 取字段名的 input 处理器，会在守卫分支提前 return——「填了没反应」是处理器静默早退，不是输入失败。修法：走查里绕过事件链，直接 `page.setData` 注入表单值，再触发提交按钮断言结果。

## 问题现象

1. `await element.input('张三')` 执行成功，无报错
2. 提交后表单校验提示字段为空——值没进 data
3. 手动在模拟器里输入一切正常，仅 automator 环境复现

## 根因：合成事件没有 currentTarget.dataset

出问题的处理器长这样：

```ts
onInput(e: WechatMiniprogram.Input) {
  const field = e.currentTarget.dataset.field;   // 合成事件里是 undefined
  if (!field) return;                            // 静默早退 ← 表现为「没反应」
  this.setData({ [field]: e.detail.value });
}
```

真实输入经由触摸管线派发，`currentTarget` 携带节点上挂的 `data-field`；automator 注入的合成事件不经过这条管线，节点上下文是空的。守卫 `if (!field) return` 本身是好防御，但它把自动化场景下的失败变成了静默——不报错、不进值，两头都看不出异常。

## 解决方案

走查侧绕过事件链，直接注入 data，再走提交路径：

```ts
const page = await miniProgram.currentPage();
await page.setData({ form: { ...page.data().form, name: '张三' } });
// 点击提交按钮，后续断言走正常交互
await (await page.$('.submit-btn')).tap();
```

页面代码侧如果想兼顾自动化，把 dataset 依赖改成显式参数：

```xml
<input data-field="name" bindinput="onNameInput" />
```

```ts
onNameInput(e: WechatMiniprogram.Input) {
  // 处理器自己知道字段名，不再依赖 e.currentTarget.dataset
  this.setData({ 'form.name': e.detail.value });
}
```

<InfoBox variant="warning" title="注意事项">

这不只是自动化兼容问题，也是页面代码的脆弱点：dataset 字符串拼错（data-field 写成 data-feild）同样静默早退。守卫分支建议至少 `console.warn` 一行，别让「取不到参数」变成无声失败。同类环境差异坑：[automator 切角色一直拿不到登录态？reLaunch 不触发 onLaunch](/blog/automator-relaunch-skips-onlaunch)。

</InfoBox>

## 常见问题

### miniprogram-automator input 没生效怎么办？

先查处理器是否从 currentTarget.dataset 取参——合成事件里它是 undefined，处理器在守卫处提前 return。两条修法：走查里 page.setData 直接注入表单值；页面代码把 dataset 依赖改成显式参数，兼顾真实与自动化两种触发路径。

### currentTarget 和 target 的 dataset 有什么区别？

currentTarget 是事件绑定所在节点，target 是实际触发的节点，冒泡场景下两者不同。automator 合成事件不经过真实触摸管线，两者都可能缺业务 dataset；依赖 dataset 的处理器在走查里要么显式传参，要么 setData 绕过。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24 年电商从业经历，专注把 AI 落进真实业务场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">找我合作</a>
</div>
