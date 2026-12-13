---
title: "automator 切角色一直拿不到登录态？reLaunch 不触发 onLaunch"
description: "小程序自动化里 reLaunch 只清页面栈不重跑 onLaunch，全局登录态没重建；先让页面发一次真实请求让 ensureLogin 预热，再断言角色。"
date: 2026-12-13
tags: [微信小程序, 自动化测试]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "miniprogram-automator reLaunch 后 app.onLaunch 会重新执行吗？"
    a: "不会。reLaunch 是页面栈级 API，只清空页面栈并重跑页面生命周期；App.onLaunch 是冷启动一次性逻辑，不随 reLaunch 重跑，disconnect 再重连 automator 也只影响调试协议连接，不触碰小程序生命周期。要重建全局态，用预热请求触发兜底重登，或 cli quit 冷重启。"
  - q: "自动化测试怎么切换小程序登录角色？"
    a: "三步：把目标角色的登录码写进 wx.login 桩 → reLaunch 到目标页 → 让页面先发一次必发请求，全局兜底逻辑校验旧令牌失败后用新码重登，然后断言角色特征。预热比冷重启快得多，走查里默认用预热。"
---

用 miniprogram-automator 给小程序写多角色走查：店主身份跑完一段，`reLaunch` 回首页准备切店员——页面上的角色特征还是店主的，换挡失败。

## TL;DR

`reLaunch` 只清页面栈、重跑页面级生命周期；`App.onLaunch` 是冷启动一次性逻辑，不随 reLaunch 重跑——缓存在 app 实例上的全局登录态自然不会重建。修法不是重启应用，而是「预热」：reLaunch 后让页面先发一次必发请求，全局兜底逻辑（ensureLogin 式的令牌校验失败即重登）会用新角色的登录码换新令牌，之后再断言角色。

## 问题现象

1. automator 里把 `wx.login` 的 mock 返回值换成店员登录码，reLaunch 后页面仍按店主渲染
2. 手动在开发者工具里清缓存重启就正常——于是误判为 automator 环境问题，绕了远路
3. `miniProgram.disconnect()` 再重连，角色依旧不变

## 根因：reLaunch 不触发 onLaunch

全局登录态这类数据挂在 app 实例上，只在 `App.onLaunch` 时机初始化；而 `reLaunch` 的作用域是页面栈——清栈、重跑目标页的生命周期，app 级钩子完全不在它的职责里。所以「换了登录码 + reLaunch」的组合只换了数据源，没换缓存里的旧令牌，页面拿旧令牌请求，角色特征自然还是上一个的。disconnect/connect 是调试协议层的动作，同样碰不到小程序生命周期。

## 解决方案

预热三步：换码 → reLaunch → 必发请求触发兜底重登：

```ts
// ① 换角色：注入新角色的登录码
await mockLoginCode('staff');

// ② reLaunch 到目标页
await miniProgram.reLaunch('/pages/home/index');

// ③ 预热：等首页自己的首屏请求完成——
//    全局兜底（ensureLogin）发现旧令牌无效，用新码重登
const page = await miniProgram.currentPage();
await page.waitFor('.role-badge');

// ④ 断言角色特征
const badge = await page.$('.role-badge');
expect(await badge.text()).toContain('店员');
```

关键在第 ③ 步：预热请求必须挑「必发请求」（首屏数据、用户信息这类每次进页都发的），不要挑可能被本地缓存短路的方法，否则预热落空、断言又扑空。

<InfoBox variant="warning" title="注意事项">

彻底重建 app 实例只有冷重启一条路（`cli quit` 后重新 automator launch），代价是每次几十秒，走查里只在「换码 + 预热」不奏效时用。断言角色前先确认预热已生效（等首屏元素而非等固定毫秒），固定等待在 CI 机器上会随机翻车。同系列两篇：[automator input 填了没反应？合成事件没有 currentTarget.dataset](/blog/automator-input-no-dataset)、[automator 截图总是地图页？chooseLocation 原生层关不掉](/blog/automator-native-layer-screenshot)。

</InfoBox>

## 常见问题

### miniprogram-automator reLaunch 后 app.onLaunch 会重新执行吗？

不会。reLaunch 是页面栈级 API，只清栈重跑页面生命周期；App.onLaunch 冷启动执行一次。disconnect 重连也只是调试协议层动作。重建全局态两条路：预热请求触发兜底重登（快），或 cli quit 冷重启（彻底但慢）。

### 自动化测试怎么切换小程序登录角色？

把目标角色登录码写进 wx.login 桩 → reLaunch 到目标页 → 页面先发一次必发请求触发兜底重登 → 断言角色特征。预热路径比冷重启快一个量级，是走查默认路径；预热失败再考虑冷重启。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24 年电商从业经历，专注把 AI 落进真实业务场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">找我合作</a>
</div>
