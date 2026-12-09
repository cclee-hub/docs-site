---
title: "Cloudflare 吞掉 5xx JSON？API 错误码一律改 4xx 透传"
description: "经 Cloudflare 橙云代理的 API，源站 5xx 响应会被替换为纯文本 error code: 5xx，结构化 JSON 到不了客户端；4xx 全部透传，业务错误码应一律映射为 404/422/429。"
date: 2026-12-09
tags: [Cloudflare, API, 服务器运维]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Cloudflare 报 500/522 是源站的问题吗？"
    a: "5xx 家族多数情况源于源站或链路，但在橙云代理下，客户端看到的 5xx 可能根本不是源站响应——Cloudflare 会用自家纯文本错误页替换。判定要看源站 access log：本文场景里源站正常发出了 JSON，客户端却收到纯文本 error code: 5xx。"
  - q: "为什么 4xx 能透传而 5xx 不能？"
    a: "Cloudflare 把 5xx 视为需要介入展示的错误（替换为 error code: 5xx 纯文本），4xx 视为业务响应原样转发。实测同一接口 502/504 的 JSON 被替换、404 的结构化 JSON 原样到达客户端。"
  - q: "自研 API 的业务错误该怎么设计？"
    a: "错误码一律 4xx 化：资源不存在用 404，参数校验失败用 422，限流用 429；5xx 只留给真正的基础设施故障。这样客户端在任何错误场景下都能拿到结构化错误体，而不是 CDN 的纯文本页。"
---

在验证一个经 Cloudflare 橙云代理的自研 API 时，源站明明返回了结构化错误 JSON，客户端拿到的却是一段纯文本：`error code: 502`。

在开发 [CCLee 服务器哨兵](/docs/server-sentinel) 时踩到 Cloudflare 的一个代理行为——Linux 服务器的监控预警与备份可用性托管，覆盖性能、可用性、安全、备份四类监控。

## TL;DR

橙云代理下，源站的 5xx 响应会被 Cloudflare 替换为纯文本 `error code: 5xx`，JSON 到不了客户端；4xx 全部原样透传。自研 API 的业务错误码一律 4xx 化（404/422/429），5xx 只留给真基础设施故障。

## 问题现象

接口层面明明有完善的错误处理：源站返回带错误码和消息的结构化 JSON。但客户端 `curl` 收到的响应是：

```text
error code: 502
```

`Content-Type` 是 `text/plain`，没有任何 JSON 结构。换 504、换 500，现象一致——错误响应「变成了非 JSON」，前端拿到的 body 无法解析。

## 根因：Cloudflare 只替换 5xx，4xx 原样透传

这个「接口返回非 JSON」的现象不在应用层：源站的 nginx access log 显示，JSON 响应完整发送了。替换发生在 Cloudflare 代理层——对 5xx 级别的响应，橙云会用自家的纯文本错误页（`error code: 5xx`）覆盖源站 body。

关键在不对称性：实测同一接口，502/504 的结构化 JSON 被替换，404 的结构化 JSON 原样到达客户端。也就是说 4xx 透传正常，5xx 必被吞。

## 解决方案：业务错误码 4xx 化

把自研 API 的对外错误码全部收敛到 4xx 区间，5xx 不再对外暴露：

| 业务场景 | 对外状态码 |
|----------|-----------|
| 资源不存在 | 404 |
| 参数校验失败 | 422 |
| 限流/超频 | 429 |
| 真正的基础设施故障 | 5xx（此时纯文本错误页反而语义正确） |

映射完成后，客户端在任何业务错误下都能拿到结构化 JSON；唯一会变成纯文本的场景只剩基础设施真挂了——那种场景下 CDN 错误页就是正确的表达。

### 验证：同接口双码对照

同一接口构造两种响应实测：返回 502/504 时客户端收到 `error code: 5xx` 纯文本；返回 404 时客户端收到完整 JSON。对照确认替换边界正好落在 4xx/5xx 分界上，与源站日志证据互相印证。

<InfoBox variant="warning" title="注意事项">

判定这类「响应被换掉」的问题，要看源站侧证据（nginx access log），不能只看客户端收到的内容。CDN 错误页替换是代理层行为，客户端重试逻辑解决不了它——先分清响应是谁发出的。

</InfoBox>

## 常见问题

### Cloudflare 报 500/522 是源站的问题吗？

5xx 家族多数情况源于源站或链路，但在橙云代理下，客户端看到的 5xx 可能根本不是源站响应——Cloudflare 会用自家纯文本错误页替换。判定要看源站 access log：本文场景里源站正常发出了 JSON，客户端却收到纯文本 `error code: 5xx`。

### 为什么 4xx 能透传而 5xx 不能？

Cloudflare 把 5xx 视为需要介入展示的错误（替换为 `error code: 5xx` 纯文本），4xx 视为业务响应原样转发。实测同一接口 502/504 的 JSON 被替换、404 的结构化 JSON 原样到达客户端。

### 自研 API 的业务错误该怎么设计？

错误码一律 4xx 化：资源不存在用 404，参数校验失败用 422，限流用 429；5xx 只留给真正的基础设施故障。这样客户端在任何错误场景下都能拿到结构化错误体，而不是 CDN 的纯文本页。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24年电商行业实战经验，专注将AI能力落地于真实商业场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">合作咨询</a>
</div>
