---
title: "Drizzle db.execute 时间字段是字符串？.getTime() 报错根因"
description: "drizzle db.execute 返回的 timestamptz 是字符串不是 Date，调 .getTime() 抛错 500：drizzle 在驱动层把时间解析器换成原样透传，日期比较写成 SQL 布尔列即可。"
date: 2026-12-13
tags: [Drizzle, PostgreSQL, Node.js]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "为什么 drizzle 查询返回的时间字段是字符串而不是 Date？"
    a: "drizzle-orm 0.45.4 的 node-postgres 会话对 TIMESTAMPTZ（OID 1184）、TIMESTAMP（1114）、DATE（1082）等类型统一传身份解析器 (val) => val，字符串在驱动层原样透传；只有带 schema 的列映射才会经 mapFromDriverValue 转回 Date。db.execute 没有列映射，拿到的必然是字符串，TS 侧 as 断言改变不了运行时。"
  - q: "时间字段报 getTime is not a function 怎么修？"
    a: "把日期比较下放 SQL：布尔表达式 (created_at >= now() - interval '7 days') 直接输出结果列，应用层拿到的就是布尔值。我们按此改造商品列表接口后恢复 200，7 天内有标、超 8 天无标的断言双通过。非要在 TS 侧转也别裸 new Date(字符串)——该格式带微秒精度和 +00 时区，属 V8 宽松解析，规范外行为换运行时不保证。"
  - q: "能把 pg 的类型解析器全局改回 Date 吗？"
    a: "技术上可行但不建议。全局解析器是进程级的，drizzle 的 timestamp 列映射器按「输入是字符串」设计，收到 Date 会走原样返回分支——schema 查询表面不变，转换责任却从 drizzle 内部挪到了你的补丁上，之后 drizzle 对映射器的任何调整都和补丁互相看不见。日期计算放 SQL 侧不碰任何一层的行为契约。"
---

在一个商品列表接口的 SELECT 里加上 created_at、打算在 TS 侧算「上架是否满 7 天」，接口当场整条 500，响应体里连一个 JSON 字段都没有。

## TL;DR

- drizzle-orm 0.45.4 的 node-postgres 会话给每条查询配了一套自定义类型解析器：timestamptz、timestamp、date、interval 及对应数组类型一律原样透传。`db.execute` 拿到的时间字段是字符串（形如 `2026-12-10 18:51:18.373086+00`），`.getTime()` 必抛 `TypeError`，接口 500。
- 解法：日期比较写成 SQL 布尔列，`(p.created_at >= now() - interval '7 days') AS is_new`，比较在 PostgreSQL 内部完成，应用层只拿布尔结果。
- 同一条 SQL 直连 pg Client 返回 `Date`、经 `db.execute` 返回字符串——返回类型由入口决定，不是你的 SQL 写错了。

## 问题现象：接口 500，响应里没有 JSON

`db.execute` 返回的时间字段是字符串，对它调 `.getTime()` 会抛 `getTime is not a function`，把整个接口打成 500。最初的做法很直接——把 `created_at` 加进 SELECT，TS 侧算差值：

```ts
import { sql } from 'drizzle-orm';
import { db } from './db';

const rows = (await db.execute(sql`
  SELECT p.id, p.name, p.created_at
  FROM products p
  WHERE p.listed = true
`)).rows as { id: string; name: string; created_at: Date }[];

for (const r of rows) {
  const isNew = Date.now() - r.created_at.getTime() < 7 * 24 * 3600 * 1000; // 这里抛错
}
```

`as` 断言声明了 `Date`，编译器照单全收；运行时 `r.created_at` 是字符串，循环第一圈就抛 `getTime is not a function`。Express 5 的错误处理把异常转成 500，响应里没有任何可辨认的 JSON——客户端只看到请求挂掉。

排查时第一反应是 SQL 写错。把同一条 SQL 拿到直连 pg Client 里跑：同一列，返回的是 `Date`。同一个库、同一条语句，返回类型由入口决定——方向这才从「检查 SQL」转到「db 层做了什么」。

## 根因：drizzle 在查询层把时间解析器换成了原样透传

drizzle 的 node-postgres 会话（`NodePgPreparedQuery`）在构造查询配置时自带一套 `types.getTypeParser`：TIMESTAMPTZ（OID 1184）、TIMESTAMP（1114）、DATE（1082）、INTERVAL（1187）、时间数组类型（1115/1185/1182）、numeric 数组（1231）全部命中同一分支——返回 `(val) => val`，字符串原样透传（drizzle-orm 0.45.4 源码，`node-postgres/session.cjs`）。pg-types 的默认解析器在这一层没有参与，`Date` 在驱动入口就被拦掉了。

三条入口路径的实际行为：

| 入口 | 时间列的解析 | 返回类型 |
|---|---|---|
| 直连 pg（Client/Pool 原生查询） | pg-types 默认解析器 | `Date` |
| `db.select()`（带 schema 列映射） | 透传字符串，列映射器转回 | `Date` |
| `db.execute`（原始 SQL，无映射） | 透传字符串 | 字符串 |

字符串是 drizzle 的中间表示。它自己的 timestamp 列映射器 `mapFromDriverValue` 按「驱动给字符串」设计：`typeof value === "string"` 才 `new Date(...)`，已是 `Date` 则原样返回（`pg-core/columns/timestamp.cjs`，0.45.4）。`db.select()` 走完了这段映射所以拿到 `Date`；`db.execute` 没有任何列映射，中间表示就原样漏给了调用方。这也解释了排查时的双入口不一致：直连 pg 走默认解析器，`db.execute` 走透传。TS 在这条路上帮不上忙——`as` 断言什么编译器就信什么，运行时不复核。

时间字段「变成字符串」的另一种常见怀疑对象是时区或序列化层（JSON.stringify、响应拦截器），这个坑里都不沾：字符串在驱动返回那一刻就已经是字符串。

## 解决方案：日期比较写成 SQL 布尔列

让比较留在 PostgreSQL 内部完成，布尔结果作为一个普通列返回，应用层不接触任何时间类型转换：

```ts
import { sql } from 'drizzle-orm';
import { db } from './db';

const products = (await db.execute(sql`
  SELECT p.id, p.name,
         (p.created_at >= now() - interval '7 days') AS is_new
  FROM products p
  WHERE p.listed = true
  ORDER BY p.sort_order
`)).rows as { id: string; name: string; is_new: boolean }[];

// is_new 已经是布尔值，直接用
```

比较发生在 PG 内部，`interval '7 days'` 由数据库统一解释，字符串与 `Date` 之争被整个绕开；阈值要调，改 SQL 一处即可。这条写法当时直接上了生产：接口恢复 200，「7 天内有标、超 8 天无标」两条断言双通过。同一个判断，拿的是确定类型的结果列。

如果确实要在 TS 侧拿到时间值本身（比如回显精确的上架时间），让 PG 直接产出目标格式更稳：`to_char(p.created_at, 'YYYY-MM-DD HH24:MI:SS')` 或 `p.created_at::text`，拿到的是「契约内的字符串」，而不是「声称是 Date 的字符串」。

<InfoBox variant="warning" title="注意事项">

- 透传名单不止时间标量：numeric 数组（OID 1231）、timestamp/timestamptz/date 数组（1115/1185/1182）同样原样返回，`array_agg` 聚合时间列时留意。
- `ORDER BY p.created_at` 不受影响：排序在 PostgreSQL 内部完成，与返回类型无关。
- 结论核验自 drizzle-orm 0.45.4 源码；其他驱动同样覆写解析器（如 neon-http 源码可见 `setTypeParser`），但未逐版实测。升级 drizzle 后建议先跑一条 `SELECT now()` 确认返回类型，再动日期逻辑。

</InfoBox>

这是 drizzle 一族「文档不写、静默改行为」的坑之一。如果你在迁移侧也撞见 drizzle [报成功却没执行](/blog/drizzle-journal-future-timestamp-silent-skip)，那是同一族的另一个静默坑：journal 水位把迁移压住了。

## 为什么不把解析器全局改回 Date

给 pg 注册全局 `types.setTypeParser` 恢复 `Date` 能让 `db.execute` 变回熟悉的样子，但同时改掉所有查询的行为基础，得不偿失。全局解析器是进程级的：drizzle 的列映射器按「输入是字符串」设计，收到 `Date` 会走原样返回分支——schema 查询表面不变，转换责任却从 drizzle 内部挪到了你的补丁上，之后 drizzle 对映射器的任何调整都和补丁互相看不见。日期计算放 SQL 侧，不碰任何一层的行为契约，`db.execute` 与 `db.select()` 两条路都维持原样。

## 常见问题

### 为什么 drizzle 查询返回的时间字段是字符串而不是 Date？

drizzle-orm 0.45.4 的 node-postgres 会话对 TIMESTAMPTZ（OID 1184）、TIMESTAMP（1114）、DATE（1082）等类型统一传身份解析器 `(val) => val`，字符串在驱动层原样透传；只有带 schema 的列映射才会经 `mapFromDriverValue` 转回 `Date`。`db.execute` 没有列映射，拿到的必然是字符串，TS 侧 `as` 断言改变不了运行时。

### 时间字段报 getTime is not a function 怎么修？

把日期比较下放 SQL：布尔表达式 `(created_at >= now() - interval '7 days')` 直接输出结果列，应用层拿到的就是布尔值。我们按此改造商品列表接口后恢复 200，7 天内有标、超 8 天无标的断言双通过。非要在 TS 侧转也别裸 `new Date(字符串)`——该格式带微秒精度和 `+00` 时区，属 V8 宽松解析，规范外行为换运行时不保证。

### 能把 pg 的类型解析器全局改回 Date 吗？

技术上可行但不建议。全局解析器是进程级的，drizzle 的 timestamp 列映射器按「输入是字符串」设计，收到 `Date` 会走原样返回分支——schema 查询表面不变，转换责任却从 drizzle 内部挪到了你的补丁上，之后 drizzle 对映射器的任何调整都和补丁互相看不见。日期计算放 SQL 侧不碰任何一层的行为契约。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24年电商行业实战经验，专注将AI能力落地于真实商业场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">合作咨询</a>
</div>
