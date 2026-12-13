---
title: "Node fetch 连部分本机端口必失败？undici 受阻端口名单"
description: "绑定正常、lsof 正常，fetch http://127.0.0.1:4190 必抛 bad port——4190(ManageSieve) 在 undici 移植的受阻端口名单内，相邻端口全通；回环 mock 服务选端口先避名单"
date: 2026-12-13
tags: [Node.js, undici]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Node fetch 报 bad port 是什么原因？"
    a: "Node 内置 fetch（undici）移植了浏览器侧的受阻端口名单，对名单内端口的请求在发起前直接拒绝，cause 是 bad port——与服务是否监听、绑定是否成功完全无关。换名单外端口即可。"
  - q: "undici 的受阻端口名单包含哪些端口？"
    a: "它沿用 Chromium 的 blocked port 列表（防跨协议攻击），包括 4190(ManageSieve)、5060(SIP)、6000(X11) 等一批历史敏感端口；完整清单见 undici 源码的 blockedPortList。选本地 mock 端口时避开即可，如 4191。"
---

本地集成校验脚本自起一个回环 mock 服务监听 `127.0.0.1:4190`，被测的 Node 服务进程用 `fetch` 调它时**必抛** `wx_unreachable`（cause=`bad port`）——相邻端口 4189、4191-4195 全部正常，绑定与 `lsof` 检查都无异常。

## TL;DR

Node 的内置 fetch 由 undici 实现，undici 移植了浏览器侧的**受阻端口名单**（防跨协议攻击）：对名单内端口的请求在发起前直接拒绝，报 `bad port`，与目标服务是否监听无关。4190（ManageSieve 协议端口）在名单内。解法：本机回环 mock 服务选端口时避开名单（4191 等），并提供环境变量可覆盖。

## 问题现象

```text
fetch('http://127.0.0.1:4190/…')  → TypeError, cause = "bad port"
fetch('http://127.0.0.1:4189/…')  → 正常
fetch('http://127.0.0.1:4191/…')  → 正常
```

三个误导项：mock 进程绑定成功（`lsof` 可见 LISTEN）；telnet 直连 4190 能通（受阻名单只拦 fetch 发起方，不拦其他客户端）；换回环地址、换协议写法都无效——因为拦截发生在 URL 解析后的端口检查。

排查弯路：先怀疑代理与防火墙，再怀疑 mock 服务没绑上——全部排除后，做「相邻端口扫描」才注意到失败与端口号本身强相关：4190 挂、4189/4191 通，这指向客户端侧的端口名单而非服务侧。

## 根因：undici 移植了 Chromium 的 blocked port 列表

浏览器禁止网页脚本访问一批「非 HTTP 语境的历史协议端口」（防止用 HTTP 请求打击 FTP/邮件/打印等协议栈），undici 把这份名单带进了 Node 的 fetch：请求 URL 的端口命中名单时，连接根本不建立，cause 直接是 `bad port`。

4190 是 ManageSieve 协议端口，在名单内；4191 不在。这就是「一个端口必挂、相邻端口全通」的完整解释——服务端怎么配置都救不了发起方的名单。

## 解决方案

1. mock 端口避开受阻名单：默认端口改用 4191，名单内端口一律不选：

```ts
const mockPort = Number(process.env.MOCK_PORT ?? 4191);   // 4190 不可用
mock.listen(mockPort, "127.0.0.1");
```

2. 断言纪律：涉及端口的用例把端口写成可覆盖的环境变量，避免把「名单端口」固化进脚本默认值。

3. 快速自检：怀疑某端口在名单内时，一行命令验证——`node -e "fetch('http://127.0.0.1:4190/').catch(e => console.log(e.cause))"` 输出 `bad port` 即命中名单。

<InfoBox variant="warning" title="注意事项">

这份名单只影响 fetch/undici 发起方；curl、telnet、其他 HTTP 客户端不受影响——所以「curl 能通、fetch 挂」恰恰是命中名单的签名。名单是静态的（随 undici 版本走），不会因本机配置改变。同理避免选 5060、6000 等端口做本地服务。

</InfoBox>

undici 的另一个行为差异——不读 http_proxy 环境变量导致代理不生效——见 [Node.js fetch 代理不生效：undici 不读 http_proxy](/blog/nodejs-fetch-wsl2-proxy-not-working)。

## 常见问题

### Node fetch 报 bad port 是什么原因？

请求 URL 的端口命中 undici 移植的浏览器受阻端口名单，连接在发起前被拒绝，cause 即 `bad port`。与目标服务是否监听无关——绑定、lsof、其他客户端连通性都可能正常。换名单外端口即可修复。

### undici 的受阻端口名单包含哪些端口？

沿用 Chromium 的 blocked port 列表（防跨协议攻击）：4190(ManageSieve)、5060(SIP)、6000(X11)、6665-6669(IRC) 等一批历史协议端口，完整清单见 undici 源码。给本机 mock/临时服务选端口时避开名单，推荐用 4191、18100 这类未占用段。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24年电商行业实战经验，专注将AI能力落地于真实商业场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">合作咨询</a>
</div>
