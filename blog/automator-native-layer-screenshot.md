---
title: "automator 截图总是地图页？chooseLocation 原生层关不掉"
description: "chooseLocation 的原生地图层不受页面栈管理，reLaunch、disconnect 都关不掉；要么 cli quit 冷重启 devtools，要么把原生层环节排到走查最后。"
date: 2026-12-13
tags: [微信小程序, 自动化测试, 微信开发者工具]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "小程序 chooseLocation 页面怎么关闭？"
    a: "wx.chooseLocation 拉起的是原生地图层，不在小程序页面栈里，reLaunch、navigateBack、automator disconnect 都关不掉它；只能用户手动返回或冷重启。自动化里最可靠的是 cli quit 后重新 automator launch，整个 devtools 冷重启。"
  - q: "automator 截图内容和页面不一致怎么办？"
    a: "先确认是否停在了原生层（chooseLocation、chooseMedia 等都会拉起）：原生层由系统渲染，小程序侧断言与截图全部失真。编排上把含原生层的环节排到走查最后一段，或原生层结束后冷重启 devtools 再继续。"
---

走查脚本跑到地址选择环节调起 `wx.chooseLocation`，之后所有截图全是地图——reLaunch 回首页、disconnect 重连都试过，地图层纹丝不动，后面十几段走查全部作废。

## TL;DR

`wx.chooseLocation` 拉起的是**原生地图层**：它不在小程序页面栈里，`reLaunch` 只管页面栈，`disconnect` 只管调试协议连接——谁都关不掉它，截图里它永远盖在最上面。两条修法：① 编排上把含原生层的环节排到走查**最后一段**，跑完即弃；② 必须继续走查时，`cli quit` 冷重启开发者工具再重新 automator launch，整个 app 实例归零重来。

## 问题现象

1. `chooseLocation` 环节结束后，`miniProgram.screenshot()` 出来的图永远是地图
2. `reLaunch('/pages/home/index')` 执行成功，截图依旧是地图
3. `disconnect()` 再 `connect()`，地图还在
4. 唯一有效的恢复手段：手动在开发者工具里点掉地图——自动化里点不到，因为原生层不在 automator 的页面树里

## 根因：chooseLocation 原生层不受页面栈管理

小程序页面栈只管 web 渲染层的页面；`chooseLocation`、`chooseMedia` 这类能力由客户端原生组件承载，层级在 web 渲染层之上。automator 的 API 面（reLaunch、page、element）全部作用在 web 渲染层上，对原生层没有一只手能伸过去——所以「自动化关掉原生层」在当前 API 下不存在解，只能绕：要么别让它挡路（编排），要么整体重来（冷重启）。

## 解决方案

**方案一（首选）：编排规避。** 把含原生层的环节排到最后一段：

```ts
// walkfile 编排：原生层环节置尾
segments: [
  { name: '首页-商品-购物车', pages: [...] },
  { name: '订单-表单', pages: [...] },
  { name: '地址选择（原生层，置尾）', pages: [...] },   // 最后跑
]
```

**方案二：冷重启。** 原生层环节必须前置时（比如依赖它产生的地址数据），跑完后冷重启：

```sh
# 走查脚本内嵌：结束当前 devtools 进程，重新拉起
cli quit
cli auto --project /path/to/miniprogram --auto-port 9420
```

```ts
const miniProgram = await automator.connect({ wsEndpoint: 'ws://localhost:9420' });
// app 实例全新，原生层随进程消失
```

<InfoBox variant="warning" title="注意事项">

冷重启会丢掉 automator 会话里的所有现场（登录态、mock 注入、页面栈），重启后要从头重建前置状态——所以方案二的实际成本是「重建前置」而不只是重启本身，能编排规避就编排规避。原生层家族不止 chooseLocation：chooseMedia、chooseAddress 同样拉起原生界面，编排时一并置尾。环境差异同类坑见 [automator 切角色一直拿不到登录态？reLaunch 不触发 onLaunch](/blog/automator-relaunch-skips-onlaunch)。

</InfoBox>

## 常见问题

### 小程序 chooseLocation 页面怎么关闭？

它不是页面，是原生地图层——不在页面栈里，reLaunch、navigateBack、automator disconnect 都关不掉。用户手动返回可以；自动化里只能 cli quit 冷重启开发者工具后重新 launch，原生层随进程消失。

### automator 截图内容和页面不一致怎么办？

先确认是否停在原生层（chooseLocation/chooseMedia/chooseAddress 等）。原生层由系统渲染，盖在 web 渲染层之上，小程序侧的断言与截图全部失真。编排上把原生层环节排最后，或原生层结束后冷重启 devtools 重建现场再继续。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24 年电商从业经历，专注把 AI 落进真实业务场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">找我合作</a>
</div>
