---
title: "Cloudflare 橙云+国内源站超时？两段国际链路拥塞，切灰云"
description: "橙云代理 + 源站在国内 = 两段都走国际拥塞链路，TTFB 5–50s 且偶发 520；切灰云 DNS only 直连后 50s 降到 60ms，ping 对比 CF 边缘与源站丢包可定位。"
date: 2026-12-09
tags: [Cloudflare, 服务器运维, DNS]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "cloudflare 国内访问慢怎么办？"
    a: "先判断是不是橙云 + 国内源站组合：dig 看解析是否落到 CF IP 段（172.67/104.21 开头），ping 对比 CF 边缘与源站丢包。确认后把该子域 DNS 记录切灰云（DNS only），流量不再绕国际链路。实测同日 TTFB 从 50 秒降到 60 毫秒。"
  - q: "cloudflare 国内如何加速？"
    a: "免费版橙云节点在国内没有就近接入，客户端到 CF 边缘、CF 边缘回源两段都走国际链路，拥塞时段灾难级超时。自建站最直接的加速是切灰云直连源站；付费方案才是 CF 中国网络（需企业版 + 备案）。"
  - q: "怎么判断域名走了 Cloudflare 橙云？"
    a: "dig +short 看解析结果：返回 172.67.x.x 或 104.21.x.x 开头的 IP 即橙云（CF 代理段）；返回源站自己的 IP 是灰云（DNS only）。配合 ping CF 边缘与源站对比丢包率，能进一步确认链路瓶颈在哪段。"
---

一个橙云代理的子域，国内访问点任何栏目都超时，公网 `/health` 首字节 5–50 秒还偶发 520。第一轮排查盯了服务器整整一圈——CPU、内存、进程、nginx，全部正常。

在开发 [CCLee 服务器哨兵](/docs/server-sentinel) 时，站点可用性是托管监控的核心项之一——Linux 服务器的监控预警与备份可用性托管，覆盖性能、可用性、安全、备份四类监控。

## TL;DR

橙云 + 源站在国内 = 客户端→CF 边缘、CF→源站两段全走国际拥塞链路，国内访问灾难级超时。排查入口：`dig +short` 看是否解析到 CF IP 段（172.67/104.21 开头），再 ping 对比 CF 边缘与源站丢包。处置是把该子域 DNS 记录切灰云（DNS only）——实测同日 TTFB 从 50 秒级降到 60 毫秒。

## 症状：整站点不动，源站却健康

2026-11-21 实测的读数组合：

- 国内浏览器访问橙云子域，点击任意栏目超时
- 公网 `/health` TTFB 5–50 秒，偶发 520
- 同刻源站 ping 丢包 0%、RTT 17ms，服务器本地 API 响应 3ms
- nginx access log 里挂起是间歇 flap：499（客户端放弃）与 304（秒回）交替

「国内打开慢」「间歇超时」「偶尔能刷出来」都是同一形态——不是全断，是灾难级抖动。

## 弯路：先查了一圈服务器

第一轮按「服务器慢」排查：负载、内存、慢查询、进程数，全绿。第二轮才看 DNS：`dig +short` 返回的是 172.67/104.21 段——Cloudflare 代理 IP，不是源站 IP。方向从一开始就错了：慢的不在源站，在链路。

## 根因：橙云 + 国内源站 = 两段国际链路

免费版 Cloudflare 的节点在国内没有就近接入。橙云开启后流量路径变成：

1. 国内客户端 → CF 边缘节点：国际链路，拥塞时段丢包 85%、RTT 280ms
2. CF 边缘 → 国内源站回源：又一段国际链路

两段串行，拥塞相乘。对照证据是同域名体系里已灰云直连的子域（解析直接落到源站 IP 8.129.229.155）国内访问完全正常——同一台源站，唯一变量是云朵颜色。

## 解决：该子域切灰云（DNS only）

CF 后台把该子域的 DNS 记录从 Proxied 切成 DNS only，解析直接回落源站 IP。两个前提：

- 源站已有自己的 TLS 证书（Let's Encrypt 泛域名），不依赖 CF 边缘证书
- 源站能承受公网直暴（不再有 CF 挡 DDoS），自建站流量规模下是合理取舍

注意账户级 API token 没有 DNS 记录写权限，切云这一步只能人工在后台点。切完同日复测：TTFB 从 50 秒级降到 60ms，两个子域（一个到阿里云源站、一个到腾讯云源站）全部恢复正常。

<InfoBox variant="warning" title="注意事项">

切灰云的代价是源站 IP 公开暴露且失去 CF 防护——对自建站是可接受的取舍，对需要隐藏源站或防 DDoS 的业务不适用。另外本文结论只针对「橙云 + 国内源站」组合；源站在海外时橙云反而常是正解，别套错方向。

</InfoBox>

同属 Cloudflare 代理层的坑还有：源站返回 5xx 时客户端收到的是 CF 替换的纯文本错误页，结构化 JSON 被吞——自研 API 错误码应一律 4xx 化，见 [Cloudflare 吞掉 5xx JSON？API 错误码一律改 4xx 透传](/blog/cloudflare-5xx-replaces-json)。

## 常见问题

### cloudflare 国内访问慢怎么办？

先判断是不是橙云 + 国内源站组合：dig 看解析是否落到 CF IP 段（172.67/104.21 开头），ping 对比 CF 边缘与源站丢包。确认后把该子域 DNS 记录切灰云（DNS only），流量不再绕国际链路。实测同日 TTFB 从 50 秒降到 60 毫秒。

### cloudflare 国内如何加速？

免费版橙云节点在国内没有就近接入，客户端到 CF 边缘、CF 边缘回源两段都走国际链路，拥塞时段灾难级超时。自建站最直接的加速是切灰云直连源站；付费方案才是 CF 中国网络（需企业版 + 备案）。

### 怎么判断域名走了 Cloudflare 橙云？

dig +short 看解析结果：返回 172.67.x.x 或 104.21.x.x 开头的 IP 即橙云（CF 代理段）；返回源站自己的 IP 是灰云（DNS only）。配合 ping CF 边缘与源站对比丢包率，能进一步确认链路瓶颈在哪段。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24年电商行业实战经验，专注将AI能力落地于真实商业场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">合作咨询</a>
</div>
