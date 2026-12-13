---
title: "微信支付 API v3 一直 401？Authorization 签名头三处拼错"
description: "scheme 必须是 WECHATPAY2-SHA256-RSA2048 而非 SHA256withRSA，头里带 mchid；少 accept-language 直接 406。mock 全绿≠真实通过，换证书后须全量重跑。"
date: 2026-12-13
tags: [微信支付, Node.js, API]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "微信支付 v3 的 Authorization 头格式是什么？"
    a: "形如 WECHATPAY2-SHA256-RSA2048 mchid=\"商户号\",nonce_str=\"随机串\",timestamp=\"秒级时间戳\",serial_no=\"证书序列号\",signature=\"签名\"。五个字段缺一不可，scheme 名称必须是 WECHATPAY2-SHA256-RSA2048——写证书描述里的 SHA256withRSA 会 401。"
  - q: "微信支付 API 报 401 签名错误怎么排查？"
    a: "按构造顺序核对五件事：scheme 令牌、mchid 是否在头里、serial_no 与当前证书一致、签名串的换行拼接顺序、请求体与签名用的 body 完全一致。另外缺 Accept-Language 头会以 406 报出来，别和 401 混在一起查。"
---

Node.js 服务直连微信支付 API v3（下单、查单、发货信息录入），签名逻辑自己拼。本地 mock 桩全绿，一打到真实网关就 401，改完签名又冒出 406——两个错轮流出现。

## TL;DR

三处拼法错一处即被网关拒绝：① Authorization 的 scheme 字段必须是 `WECHATPAY2-SHA256-RSA2048`——证书工具里写的 `SHA256withRSA` 是算法描述语，不是 scheme 令牌；② 头里必须带 `mchid`；③ 请求缺 `Accept-Language` 头真实网关直接 406。更深一层的教训：mock 桩全绿只证明桩与代码一致，不证明协议正确——换证书、上线前必须全量真实回归。

## 问题现象

1. 本地 mock 回归全绿，真实网关返回 `401 SIGN_ERROR`
2. 按文档逐字段改完签名，401 消失，换成 `406 Not Acceptable`
3. 同一套代码，换发平台证书后回归用例从 66 条扩到 110 条才重新全绿——每次换证书都是一次全量重跑的触发点

## 根因：Authorization 三要素拼错

**scheme 令牌。** 微信支付 v3 的 Authorization 头形如：

```
WECHATPAY2-SHA256-RSA2048 mchid="1900xxxx",nonce_str="xxx",timestamp="17xx",serial_no="xxx",signature="xxx"
```

scheme 是固定令牌 `WECHATPAY2-SHA256-RSA2048`。签名证书描述里写的 `SHA256withRSA` 是 Java/OpenSSL 语境的算法名，抄进 scheme 位置网关不认——这是最常见的一处 401 来源。

**mchid 必须在头里。** 网关靠头里的 mchid 找到对应商户与证书做验签，少这个字段验签无从谈起，同样 401。

**Accept-Language。** 与签名无关的协议头：缺了它真实网关直接 406。mock 桩通常不校验这个头，所以桩全绿、真实环境报错——两个错误在真机环境才一起暴露。

## 解决方案

按这个顺序自检一遍构造代码：

```ts
const auth =
  `WECHATPAY2-SHA256-RSA2048 ` +                       // ① scheme 令牌，不是 SHA256withRSA
  `mchid="${mchid}",` +                                // ② 头里必须带商户号
  `nonce_str="${nonce}",` +
  `timestamp="${ts}",` +
  `serial_no="${serialNo}",` +
  `signature="${signature}"`;

const headers = {
  Authorization: auth,
  "Accept-Language": "en",                             // ③ 缺了真实网关 406
  "Content-Type": "application/json",
};
```

排查顺序定式：先 scheme 与 mchid（拼法错误，改完即愈），再 serial_no 与签名串拼接（换证书后高发），最后 Accept-Language（406 单独看）。

<InfoBox variant="warning" title="注意事项">

mock 全绿是假阴性高发区：桩只覆盖「代码怎么写的」，不覆盖「协议怎么要求的」。凡涉及签名/证书/协议头的模块，mock 通过后必须打一次真实环境，并把全量回归绑在换证书动作上——本例换证书后用例从 66 条扩到 110 条才重新全绿。签名与规范串是一类问题：COS 预签名虚拟域名的 UrlPart/头清单错配同构，见 [COS 预签名上传一直 403？签名路径少了 bucket](/blog/cos-presigned-virtual-host-bucket)。

</InfoBox>

## 常见问题

### 微信支付 v3 的 Authorization 头格式是什么？

`WECHATPAY2-SHA256-RSA2048 mchid="商户号",nonce_str="随机串",timestamp="秒级时间戳",serial_no="证书序列号",signature="签名"`。scheme 必须是这个固定令牌，五个字段缺一不可——mchid 少了直接验签失败。

### 微信支付 API 报 401 签名错误怎么排查？

按构造顺序核对：scheme 令牌拼写、mchid 是否在头里、serial_no 与当前证书一致、签名串换行拼接顺序、参与签名的 body 与实际发送的 body 完全一致。报 406 则单独查 Accept-Language 头。换发证书后 serial_no 变化是高发点，先查它。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24 年电商从业经历，专注把 AI 落进真实业务场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">找我合作</a>
</div>
