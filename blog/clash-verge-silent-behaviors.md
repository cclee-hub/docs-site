---
title: "Clash Verge 改配置不生效、故障转移组不切换？三个静默行为"
description: "Clash Verge 改 profile 重载不生效、fallback 组不切换？mihomo 三处静默行为：runtime 只在重新激活时重跑、探活穿透即判存活、启动误选靠后节点；附组参数与验证命令"
date: 2026-11-28
tags: [Clash, mihomo, macOS, 故障排查]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Clash Verge 改了配置不生效怎么办？"
    a: "应用内「重载」和单独重启核心都不会重跑配置链，运行时配置 clash-verge.yaml 只在 profile 重新点选激活或 App 完整重启时重新生成。命令行完整重启用 pkill -f \"[C]lash Verge.app\" 杀掉全部进程再 open -a \"Clash Verge\"，验证看 runtime 文件的 mtime 是否变化。"
  - q: "Clash 故障转移（fallback）组在节点劣化时不切换是为什么？"
    a: "fallback 只在探活失败时切换。默认探活间隔 300 秒，且探活 URL 单连接偶发穿透一次就判存活——部分丢包窗口里探活一直正常，业务流量却持续超时。把组参数收紧到 interval 60、timeout 2000、max-failed-times 2、expected-status 204 后实测：阻断首节点约 10 秒切换，解除后约 35 秒回切。"
  - q: "怎么确认故障转移组当前实际选中的节点？"
    a: "看核心日志的拨号记录，或用 external-controller API 查组状态：curl --unix-socket <sock路径> http://localhost/proxies/{组名}，响应里的 now 字段是当前选中节点。UI 显示与实际选中可能不一致，核心日志和 API 才是权威。"
---

在 Clash Verge 里改完 profile，应用内点了「重载」、核心也重启了，新配置却像没写过；另一次链路抖动期间业务请求大面积 i/o timeout，故障转移组纹丝不动停在故障节点。两个现象表面无关，根子都是 mihomo 的静默行为——UI 呈现的状态与核心的实际行为脱节。

这是在维护自己 macOS 上的 Clash Verge 代理客户端时踩到的三处 mihomo 行为——判断「配置生效了没」「节点健康不健康」，都不能看 UI 表象，要看文件 mtime、核心日志和 API。

## TL;DR

三个静默行为，各有各的判据和修法：

- **改配置不生效**：运行时配置（runtime，最终生成的 `clash-verge.yaml`）只在 profile 重新激活或 App 完整重启时重跑，应用内「重载」和单独重启核心都不算。验证 = 看它的 mtime；完整重启 = `pkill -f "[C]lash Verge.app"` 后 `open -a "Clash Verge"`。
- **故障转移组不切换**：探活盲区——默认 interval 300 秒，且探活 URL 单连接偶发穿透一次即判存活。收紧参数（`interval: 60` / `timeout: 2000` / `max-failed-times: 2` / `expected-status: 204`）并把业务优先节点放组首，实测阻断首节点约 10 秒切换、解除约 35 秒回切。
- **启动后组选错节点**：首节点首次探活未完成前，组可能先按已有结果选中靠后节点。手动触发组测速 `GET /group/{组名}/delay` 立即归位，不管它 300 秒内也会自愈。

## 场景一：改了 profile 不生效？runtime 只在重新激活时重跑

Clash Verge 应用内「重载」、单独重启核心都不会更新运行时配置，它只在 profile 重新点选激活或 App 完整重启时重新生成——判断改没生效，看 runtime 文件的 mtime。

### 现象

改完 profile，在应用里点「重载」，甚至用命令行重启核心，代理组还是老配置。检查 runtime 文件：

```bash
ls -l ~/Library/Application\ Support/io.github.clash-verge-rev.clash-verge-rev/clash-verge.yaml
# mtime 不变 —— 配置链根本没重跑
```

更隐蔽的是 `pkill -x "Clash Verge"` 这类按进程名精确匹配的杀法：只杀掉了 UI 进程，mihomo 核心还揣着老配置在跑。

### 根因

runtime 由 profile 链（base profile + 全局 Script/Merge）生成，这条链只在两个时机重跑：profile 重新激活、App 完整重启。「重载」按钮和单独的核心重启都不在这两个时机里。

### 解决方案

```bash
# 命令行完整重启：连核心一起杀（[C] 是防 pkill 匹配到自己的技巧）
pkill -f "[C]lash Verge.app"
open -a "Clash Verge"
```

或者在应用界面重新点选当前 profile，效果等价。

顺带一个 API 调用姿势：这个版本的 external-controller 走 unix socket（runtime 配置里 `external-controller-unix` 字段指向 `verge-mihomo.sock`，在系统临时目录），调用时带 socket 路径：

```bash
curl --unix-socket /path/to/verge-mihomo.sock http://localhost/proxies/%E6%95%85%E9%9A%9C%E8%BD%AC%E7%A7%BB
```

## 场景二：故障转移组不切换？探活有盲区

fallback（故障转移）组只在探活失败时切换节点，探活间隔长、单连接偶发穿透即判存活，部分丢包窗口里业务持续超时而组纹丝不动——这不是 fallback 失效，是探活盲区。

### 现象

本机到 VPS 的链路间歇丢包期间，业务连接大面积 i/o timeout，核心日志记录了 464 次拨号超时、峰值 245 次/分；两台服务端逐台查过全部零异常。链路自愈后一切恢复，全程组 `now` 字段没有动过——故障转移组从头到尾没切过节点。

### 判据

**核心日志拨号超时集中爆发 + 组 `now` 不变 = 探活盲区**，不是 fallback 失效。另一个佐证：中断同样发生在 TCP 连接上，说明是本机↔VPS 链路层的间歇丢包，跟特定协议无关。

### 根因

fallback 组唯一的切换信号是探活失败。两个参数叠出盲区：

1. 探活间隔默认 300 秒，故障窗口可能整个被错过；
2. 探活 URL（gstatic 的 generate_204）单连接偶发穿透一次就判 alive——部分丢包窗下探活一直「绿」，业务流量早已大面积失败。

### 排查弯路

先怀疑的是服务端：两台 VPS 逐台查了进程状态、443 监听、重启记录、OOM、日志，全部干净——服务端确实没有问题，问题在「谁来判断该不该切换」。回到核心日志对比组状态，才定位到探活盲区。

### 解决方案

```yaml
proxy-groups:
  - name: "故障转移"
    type: fallback
    proxies: [首选节点, 备用节点]  # 业务优先走的放第一个
    url: "https://www.gstatic.com/generate_204"
    interval: 60          # 默认 300 秒太长
    timeout: 2000         # 毫秒
    max-failed-times: 2   # 连续失败 2 次即判故障
    expected-status: 204
```

改完的验证用 pf 阻断首节点做了复现实验：组约 10 秒切到备用节点，解除阻断约 35 秒回切——切换行为从「可能永远不触发」变成分钟级内确定触发。

还有一层盲区要单独说：**探活 URL 通 ≠ 业务端口通**。204 只证明 HTTP 出口活着，业务若走 IMAP、自定义 TCP 端口，探活照样全绿而业务已断。探活 URL 尽量贴近业务真实的协议与端口。

## 场景三：启动后组选了靠后的节点？首测空窗

fallback 组启动瞬间可能选中排序靠后的节点——首节点的第一次探活还没完成，组先按已有结果决策；手动触发一次组测速立即归位，放任不管 300 秒内也会自愈。

### 解决方案

```bash
curl --unix-socket /path/to/verge-mihomo.sock http://localhost/group/%E6%95%85%E9%9A%9C%E8%BD%AC%E7%A7%BB/delay
```

组测速会立刻测完组内所有节点，`now` 归位到首节点。如果不想手动干预，等首个 interval 周期结束同样自愈——知道这个空窗存在，就不会在启动后头几分钟误判「组坏了」。

<InfoBox variant="warning" title="注意事项">

- `pkill -x "Clash Verge"` 只杀 UI 杀不掉核心；要连核心一起杀用 `pkill -f "[C]lash Verge.app"`。
- 手动切节点用 `PUT /proxies/{组名}`（body 带节点名）；想恢复自动调度要用 `DELETE /proxies/{组名}` 清除固定选中——`PUT` 传空节点名会返回 400。
- 判断「配置生效了没」三件套：runtime 文件 mtime、组 `now` 字段、核心日志，UI 表象不作为依据。
- 探活 URL 要贴近业务协议与端口，gstatic 204 只证明 HTTP 出口活着。

</InfoBox>

## 常见问题

### Clash Verge 改了配置不生效怎么办？

应用内「重载」和单独重启核心都不会重跑配置链，运行时配置 clash-verge.yaml 只在 profile 重新点选激活或 App 完整重启时重新生成。命令行完整重启用 `pkill -f "[C]lash Verge.app"` 杀掉全部进程再 `open -a "Clash Verge"`，验证看 runtime 文件的 mtime 是否变化。

### Clash 故障转移（fallback）组在节点劣化时不切换是为什么？

fallback 只在探活失败时切换。默认探活间隔 300 秒，且探活 URL 单连接偶发穿透一次就判存活——部分丢包窗口里探活一直正常，业务流量却持续超时。把组参数收紧到 interval 60、timeout 2000、max-failed-times 2、expected-status 204 后实测：阻断首节点约 10 秒切换，解除后约 35 秒回切。

### 怎么确认故障转移组当前实际选中的节点？

看核心日志的拨号记录，或用 external-controller API 查组状态：`curl --unix-socket <sock路径> http://localhost/proxies/{组名}`，响应里的 `now` 字段是当前选中节点。UI 显示与实际选中可能不一致，核心日志和 API 才是权威。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24年电商行业实战经验，专注将AI能力落地于真实商业场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">合作咨询</a>
</div>
