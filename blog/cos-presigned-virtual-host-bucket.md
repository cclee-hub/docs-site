---
title: "COS 预签名上传恒 403？虚拟主机式 URL 签名路径不含桶名"
description: "COS 虚拟主机域名桶名只在 Host：手写 XML 预签名的签名路径只有 /<key> 且 q-header-list 必签 host；校验端又多比了桶名段把自家 URL 拒之门外——签名与校验口径同源"
date: 2026-12-13
tags: [腾讯云, COS, 签名]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "COS 预签名 URL 报 SignatureDoesNotMatch 怎么排查？"
    a: "与官方 SDK 同参数复算、逐字节对齐签名串。最高频的错因是虚拟主机式 URL 下签名 FormatString 的 UrlPart 写成 /<bucket>/<key>——正确只有 /<key>，桶名不在签名路径里；同时 q-header-list 必须签 host 头。"
  - q: "COS 虚拟主机式 URL 的 pathname 包含桶名吗？"
    a: "不包含。域名形如 <bucket>.cos.<region>.myqcloud.com，桶名只在 Host；pathname 从 /<key> 开始。URL 归属校验若写 startsWith('/<bucket>/') 会把自家合法 URL 全部拒掉，桶归属应比 Host，路径归属只比业务前缀。"
---

在一个 Node.js 服务里手写 COS XML 预签名 PUT：签名修正后上传能通了，业务侧的图片归属校验又把自家签发的 URL 拒为「非本租户图片地址」——两处独立报错，同一个根因：桶名到底在 URL 的哪一段。

## TL;DR

COS 虚拟主机式域名 `<bucket>.cos.<region>.myqcloud.com` 的桶名**只在 Host**：① 签名 FormatString 的 UrlPart 只有 `/<key>`（不含桶名），且 `q-header-list` 必须签 `host` 头，否则恒 403 SignatureDoesNotMatch；② 校验端 `pathname.startsWith('/<bucket>/<tenantId>/')` 多比了桶名段——pathname 实为 `/<tenantId>/...`，自家合法 URL 全被拒。解法：签名按官方 SDK 口径逐字节复算；归属校验改 host 比对 + pathname 只比业务前缀。

## 问题现象

1. 手写预签名 PUT 恒 403 `SignatureDoesNotMatch`——参数与官方 SDK 完全一致也复现
2. 签名修好后，业务校验把自家签发 URL 判为非法（校验端报「非本租户图片地址」），带图更新接口 400
3. 同一 URL：上传通、校验拒——两端对「桶名位置」的理解相反

排查弯路：403 阶段先后怀疑 secretKey 编码与过期时间格式，直到与官方 Python SDK（`qcloud_cos/cos_auth.py`）对同一组参数**逐字节复算**签名串才定位；校验阶段先怀疑租户前缀拼接，打印 pathname 才发现它根本没有桶名段。

## 根因：预签名 403 的两处来源——桶名只在 Host

虚拟主机式 URL 的结构：

```text
https://<bucket>.cos.<region>.myqcloud.com/<key>
         └──── 桶名在 Host ────┘      └ pathname 从这里开始
```

签名侧：XML API 签名串 FormatString 的 UrlPart 是 `/<key>`——**不含桶名**；且请求头里有 host 时 `q-header-list` 必须含 `host`，漏签即 SignatureDoesNotMatch。校验侧：签发出来的 URL pathname 是 `/<tenantId>/<key>`，`startsWith('/<bucket>/…')` 永远不成立——校验把桶名错误地放进了 pathname 语境。

## 解决方案

1. 签名实现（与官方口径逐字节对齐，Node 可运行）：

```ts
import crypto from "node:crypto";

function cosPresign(secretId: string, secretKey: string,
                    bucketHost: string, objectKey: string) {
  const now = Math.floor(Date.now() / 1000);
  const keyTime = `${now};${now + 600}`;
  const signKey = crypto.createHmac("sha1", secretKey).update(keyTime).digest("hex");

  const formatString = [
    "put",
    `/${objectKey}`,        // UrlPart：不含桶名
    "",                      // params
    `host=${bucketHost}\n`,  // headers：签 host，末尾带 \n
  ].join("\n");
  const stringToSign = [
    "sha1",
    keyTime,
    crypto.createHash("sha1").update(formatString).digest("hex"),
    "",
  ].join("\n");
  const signature = crypto.createHmac("sha1", signKey).update(stringToSign).digest("hex");

  const q = [
    "q-sign-algorithm=sha1", `q-ak=${secretId}`,
    `q-sign-time=${keyTime}`, `key-time=${keyTime}`,
    "q-header-list=host", "q-url-param-list=",
    `q-signature=${signature}`,
  ].join("&");
  return { url: `https://${bucketHost}/${objectKey}?${q}` };   // 桶名在 host
}
```

2. 归属校验：桶经 **host** 比对，pathname 只比业务前缀：

```ts
const u = new URL(presignedUrl);
if (u.host !== `${bucket}.cos.${region}.myqcloud.com`) throw new Error("桶不符");
if (!u.pathname.startsWith(`/${tenantId}/`)) throw new Error("租户前缀不符");
```

3. 验证链：签发 → 实传 → 公网读 → 删除全走一遍；校验端用**自家签发**的 URL 回测，别只用第三方样例。

<InfoBox variant="warning" title="注意事项">

判断「桶名在不在 pathname」先看域名形态：虚拟主机式（桶名在 Host）pathname 从 `/` 后直接是 key； path 式（`cos.<region>.myqcloud.com/<bucket>/<key>`）才含桶名段。两套口径不可混用——签名 UrlPart 与校验前缀都要跟域名形态走。

</InfoBox>

腾讯云 COS 工具链的另一个坑——coscli v1 没有 upload、对象存在性用 HEAD 判——见 [coscli 没有 upload：v1 用 cp rm sync，LHCOS 桶 HEAD 判存在](/blog/coscli-v1-cp-rm-sync-lhcos)。

## 常见问题

### COS 预签名 URL 报 SignatureDoesNotMatch 怎么排查？

用官方 SDK 对同一组参数复算签名串，逐字节比对 FormatString：UrlPart 是否多了桶名段、headers 是否签了 host、末尾换行是否带上。手写签名的两大高频错因都在虚拟主机式 URL 的「桶名位置」上。

### COS 虚拟主机式 URL 的 pathname 包含桶名吗？

不包含——桶名在 Host 里，pathname 从 `/` 后直接是对象 key。依赖 pathname 前缀做归属校验时，桶归属比 Host、租户/业务前缀比 pathname，两段各管一段，不要叠比。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24年电商行业实战经验，专注将AI能力落地于真实商业场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">合作咨询</a>
</div>
