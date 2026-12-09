---
title: "腾讯云 tccli 传 JSON 参数不生效？file:// 不展开，内容改内联"
description: "tccli 单参数 file:// 不展开，路径字符串原样进请求体导致 CAM CreatePolicy 报 Invalid policy grammar；文件内容用 $(cat) 内联，或改走 --cli-input-json 通路。"
date: 2026-12-09
tags: [腾讯云, CLI, 服务器运维]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "tccli file:// 传参为什么报 Invalid policy grammar？"
    a: "单参数的 file:// 前缀不会触发文件读取，file:///tmp/policy.json 整串被当作参数值发往服务端，CAM 收到的不是策略 JSON 而是路径文本，校验直接失败。tccli 3.1.182.1 实测如此，内容内联或改 --cli-input-json 通路即可解决。"
  - q: "腾讯云 CAM 是什么？"
    a: "CAM（Cloud Access Management）是腾讯云的访问管理服务，策略（Policy）以 JSON 文档定义允许或拒绝的操作。创建策略走 cam CreatePolicy 接口，本文的问题就出在这一接口的传参环节（3.1.182.1 实测）。"
  - q: "tccli 哪些参数能用 file://？"
    a: "--cli-input-json 全请求通路支持 file:// 读取完整请求文件；单参数前缀的 file:// 在 3.1.182.1 实测不展开。要传文件内容，用 $(cat 文件) 内联，或改用 --cli-input-json。"
---

在通过 tccli 调用 CAM `CreatePolicy` 创建策略时，`--PolicyDocument file://policy.json` 传的文件内容没有生效，接口持续返回 `InvalidParameter`，错误信息为 `Invalid policy grammar`。

在开发 [CCLee 服务器哨兵](/docs/server-sentinel) 时踩到 tccli 的一个传参行为——Linux 服务器的监控预警与备份可用性托管，覆盖性能、可用性、安全、备份四类监控。

## TL;DR

tccli 的单参数 `file://` 前缀不展开，路径字符串会原样进入请求体。把文件内容直接内联（`"$(cat policy.json)"`），或改用 `--cli-input-json` 全请求通路，问题即消失。

## 问题现象

`policy.json` 是合法 JSON，命令写法也常规，报错却指向策略语法本身：

```bash
tccli cam CreatePolicy \
  --PolicyName demo-policy \
  --PolicyDocument file://policy.json
```

服务端持续拒绝，错误信息为：

```text
Invalid policy grammar
```

错误码命中 `InvalidParameter.*Error` 族。此前七次提交全部失败在同一个报错上——无论怎么调整 JSON 内容，结果都一样。

## 根因：file:// 只在 --cli-input-json 通路展开

「策略文件传参不生效」的根因不在 JSON，也不在权限，而在 tccli 的文件读取机制：`_get_paramfile` 只接入 `--cli-input-json` 这一条全请求通路。单参数形式 `--PolicyDocument file://policy.json` 不经过这个入口，`file://` 前缀被当作普通文本，路径字符串 `file:///tmp/policy.json` 原样发进请求体。

服务端收到的是一个以 `file://` 开头的字符串，而不是策略 JSON——策略语法校验自然报 `Invalid policy grammar`。以上行为在 tccli 3.1.182.1 实测确认。

## 解决方案

单参数场景用 `$(cat)` 内联文件内容，参数多时改走 `--cli-input-json` 全请求通路。

**方案一：内容内联（改动最小）**

```bash
tccli cam CreatePolicy \
  --PolicyName demo-policy \
  --PolicyDocument "$(cat policy.json)"
```

**方案二：--cli-input-json 全请求通路**

```bash
tccli cam CreatePolicy --cli-input-json file://create-policy.json
```

`create-policy.json` 是完整的请求体：

```json
{
  "PolicyName": "demo-policy",
  "PolicyDocument": {
    "version": "2.0",
    "statement": [
      {
        "effect": "allow",
        "action": ["cos:GetService"],
        "resource": "*"
      }
    ]
  }
}
```

### 验证：单一变量对照

同内容、同版本、同命令行，只改传值方式：`file://` 形式七次全败，内容内联后一次通过。问题锁定在传参方式，不在策略内容。备份脚本里同家族的腾讯云 CLI 也要过一遍传参——此前排查 coscli v1 时就踩过[工具动词表对不上的坑](/blog/coscli-v1-cp-rm-sync-lhcos)，同一类「文档没写清的行为」。

<InfoBox variant="warning" title="注意事项">

其他接口出现同类 `InvalidParameter.*Error`「内容非法」报错时，先查传值方式，再查内容本身。`file://` 的展开行为以 tccli 3.1.182.1 实测为准，升级后如官方文档另有说明，以官方文档为准。

</InfoBox>

## 常见问题

### tccli file:// 传参为什么报 Invalid policy grammar？

单参数的 `file://` 前缀不会触发文件读取，`file:///tmp/policy.json` 整串被当作参数值发往服务端；CAM 收到的不是策略 JSON 而是路径文本，校验直接失败。tccli 3.1.182.1 实测如此。

### 腾讯云 CAM 是什么？

CAM（Cloud Access Management）是腾讯云的访问管理服务，策略（Policy）以 JSON 文档定义允许或拒绝的操作。创建策略走 `cam CreatePolicy` 接口，本文的问题就出在这一接口的传参环节。

### tccli 哪些参数能用 file://？

`--cli-input-json` 全请求通路支持 `file://` 读取完整请求文件；单参数前缀的 `file://` 实测不展开。要传文件内容，用 `$(cat 文件)` 内联，或改用 `--cli-input-json`。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24年电商行业实战经验，专注将AI能力落地于真实商业场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">合作咨询</a>
</div>
