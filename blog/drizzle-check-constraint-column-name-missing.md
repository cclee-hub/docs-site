---
title: "Drizzle CHECK 约束丢列名？check() 里要用 camelCase 属性名"
description: "drizzle-kit generate 会把 CHECK 约束里的列名静默丢弃，迁移才报 42601：check() 误写 snake_case 列名。改用 camelCase 属性名，generate 后核对生成 SQL。"
date: 2026-12-13
tags: [Drizzle, PostgreSQL, TypeScript]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "为什么 drizzle check() 里写 snake_case 列名会生成坏 SQL？"
    a: "check() 回调参数 t 的键来自 columns 对象的 TS 属性名，写成数据库列名 t.msg_type 时运行时取到 undefined，drizzle-orm 0.45.4 的 sql 模板把 undefined 序列化为空字符串，列名静默消失。结论：check 表达式引用列必须写 camelCase 属性名。"
  - q: "drizzle-kit generate 全绿但迁移报 syntax error 怎么办？"
    a: "generate 用 esbuild 加载 schema、不跑类型检查，✓ 不代表 SQL 正确；坏 CHECK 在 PostgreSQL 执行时报 42601。先跑 tsc——本例 TS2551 直接提示 Did you mean 'msgType'——再核对生成 SQL 里的列名，修 schema 后重新 generate，手改生成文件只能救急。"
  - q: "unique() 和 index() 里的列引用也要用 camelCase 吗？"
    a: "要。drizzle-orm 0.45.4 里 pgTable 回调参数 t 的键统一来自 columns 的 TS 属性名，unique().on() 与 index().on() 引用列同样写属性名。结论：三类约束引用同一规则，generate 后核对生成 SQL 一并覆盖。"
---

在给一张状态表加 CHECK 约束、跑 `drizzle-kit generate` 时，命令正常退出、迁移文件照常生成，SQL 里的列名却凭空消失——直到执行迁移，PostgreSQL 才报出 42601 语法错误。

这是发生在一个 Node.js + Express + Drizzle ORM + PostgreSQL 多租户 Web 服务里的真实案例。问题出在 Drizzle 的 schema 回调参数与 drizzle-kit 的加载链路，不在业务层。

<!-- 来源占位：产品文档页上线后，按高敏感模板在「验证」节回填产品链接 -->

## TL;DR

`check()` 表达式引用列必须写 TS 属性名（`t.msgType`），写成数据库列名（`t.msg_type`）时，运行时取到的是 `undefined`。drizzle-orm 0.45.4 的 sql 模板把 `undefined` 序列化为空字符串，列名静默丢失，`drizzle-kit generate` 照常 ✓ 通过，迁移执行才报错。改法两条主线：check 里用 camelCase 属性名；generate 后人工核对生成 SQL——编辑期再跑一次 tsc，TS2551 还能提前拦一道。

## 问题现象：generate ✓ 通过，迁移才报 syntax error

这个坑有两副面孔：generate 阶段一切正常，PostgreSQL 执行迁移时才报 `syntax error at or near "in"`（SQLSTATE 42601）。

schema 里给消息类型字段加取值范围约束，列的 TS 属性名是 `msgType`，数据库列名是 `msg_type`：

```ts
import { sql } from 'drizzle-orm';
import { check, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core';

export const messages = pgTable(
  'messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    msgType: text('msg_type').notNull(),
    attempts: integer('attempts').notNull().default(0),
  },
  (t) => [
    // ❌ t.msg_type 不存在，应为 t.msgType
    check('ck_messages_type', sql`${t.msg_type} in ('accepted', 'ready')`),
  ],
);
```

`drizzle-kit generate` 正常结束：

```text
1 tables
messages 3 columns 0 indexes 0 fks

[✓] Your SQL migration file ➜ 0000_xxx.sql
```

生成的迁移文件里，CHECK 约束变成了这样——列名没了，只剩 `in` 列表：

```sql
CREATE TABLE "messages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "msg_type" text NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  CONSTRAINT "ck_messages_type" CHECK ( in ('accepted', 'ready'))
);
```

执行迁移时 PostgreSQL 报错：

```text
syntax error at or near "in"（SQLSTATE 42601）
```

同一根因有三种可见形态：生成 SQL 里 `CHECK (` 之后直接跟 `in`；tsc 运行时报 TS2551；迁移执行报 42601 语法错误。三种形态分布在 generate、编辑器、数据库三个环节，当时真正撞见的只有最后一种，前两种都在「全绿」的错觉里被跳过了。

## 根因：check() 的 t 键是 TS 属性名，不是数据库列名

`pgTable` 第三个参数回调里的 `t`，键来自 columns 对象的 TS 属性名（`msgType`、`attempts`），不含 `msg_type` 这样的数据库列名——拼错就取到 `undefined`，而且不会报错。

### 为什么一路绿灯：两道关卡都没拦住

第一道是 generate 自身的加载方式。drizzle-kit 用 esbuild 加载 schema 文件，只做转译、不跑类型检查，`t.msg_type` 作为 `undefined` 照常执行。

第二道在 drizzle-orm 的 sql 模板里。0.45.4 的实现中，模板块为 `undefined` 时直接返回空 SQL、空参数，既不报错也不警告——列名就在这里静默消失。这也解释了坏 SQL 为什么恰好长成 `CHECK ( in ('accepted', 'ready'))`：列名位置变成空串，`in` 后面的字符串字面量照常内联。

### TS 其实抓得住，但被 generate 绕过

对同一份文件跑 tsc，立刻现形：

```text
error TS2551: Property 'msg_type' does not exist on type '{ ... }'.
Did you mean 'msgType'?
```

也就是说编辑期的防线是存在的，只是它依赖你真的跑一次 tsc；而 drizzle-kit 的 generate 有自己独立的加载链，不经过这道防线。generate 的 ✓ 只说明迁移文件写出来了，与类型是否正确无关——这正是整条静默拦截链的核心。

## 解决方案：check() 用 camelCase 属性名，generate 后核对生成 SQL

修复只有一处改动——check 表达式里用 TS 属性名引用列：

```ts
(t) => [
  // ✅ camelCase 属性名
  check('ck_messages_type', sql`${t.msgType} in ('accepted', 'ready')`),
],
```

配套的步骤有三条：

1. `check()`、`unique().on()`、`index().on()` 的列引用一律写 TS 属性名。回调参数 `t` 的键统一来自 columns 的属性名，三类约束同一规则
2. 每次 generate 后打开生成的 SQL 文件过一遍，重点看约束表达式里列名是否齐全。这个坑当时正是靠人工核对拦住的——migrate 报错之前，坏 SQL 已经躺在迁移文件里
3. 提交前跑一次 tsc。TS2551 附带的 `Did you mean 'msgType'?` 提示足够精准，笔误在编辑期就能现形

### 当时的弯路：先修 SQL，后修 schema

坏 SQL 混进迁移文件后，实际走了两步：先手工把生成文件里的 CHECK 补上列名，让迁移照常执行上线；schema 里的笔误留在代码里，到下一个提交才改掉。回头看不值得效仿——只修 SQL 不修 schema，下次 generate 会产出同样的坏 SQL；正确顺序是先改 schema、重新 generate，手改生成文件只用于救急。

### 验证：最小复现

用同版本最小复现（drizzle-orm 0.45.4、drizzle-kit 0.31.11、TypeScript 5.9.3）把三个环节各自跑了一遍：同一份错误写法，tsc 报 TS2551；`drizzle-kit generate` 退出码 0、产出 `CHECK ( in (...))`；坏语句发给 PostgreSQL 报 42601。三段行为与事故现场逐字一致，机制链完整闭合。

<!-- 来源占位：产品文档页上线后，此处按高敏感模板回填产品链接与业务价值一句 -->

## 注意事项

约束之外的列引用场景同样受属性名规则约束，集中在三条：

<InfoBox variant="warning" title="注意事项">

- 同一属性名规则覆盖 `unique().on()` 和 `index().on()`——回调参数 `t` 的键同样来自 TS 属性名，写错同样静默
- 任何 sql 模板里的列引用都受此约束：表达式索引、partial index 的 where 条件等场景同规则
- generate 的 ✓ 只代表文件写出，不代表 SQL 可执行——迁移文件提交前值得人工过目

</InfoBox>

同样的静默序列化不止影响约束定义。之前写过一篇 [UPSERT 写入全零？Drizzle sql 模板混用参数化值与 SQL 表达式的坑](/blog/2026/05/18/drizzle-raw-sql-expression-as-parameter)，讲的是同一层 sql 模板在参数化值与 SQL 表达式之间的另一处静默行为，可以对照着看。

## 常见问题

### 为什么 drizzle check() 里写 snake_case 列名会生成坏 SQL？

check() 回调参数 t 的键来自 columns 对象的 TS 属性名，写成数据库列名 t.msg_type 时运行时取到 undefined，drizzle-orm 0.45.4 的 sql 模板把 undefined 序列化为空字符串，列名静默消失。结论：check 表达式引用列必须写 camelCase 属性名。

### drizzle-kit generate 全绿但迁移报 syntax error 怎么办？

generate 用 esbuild 加载 schema、不跑类型检查，✓ 不代表 SQL 正确；坏 CHECK 在 PostgreSQL 执行时报 42601。先跑 tsc——本例 TS2551 直接提示 Did you mean 'msgType'——再核对生成 SQL 里的列名，修 schema 后重新 generate，手改生成文件只能救急。

### unique() 和 index() 里的列引用也要用 camelCase 吗？

要。drizzle-orm 0.45.4 里 pgTable 回调参数 t 的键统一来自 columns 的 TS 属性名，unique().on() 与 index().on() 引用列同样写属性名。结论：三类约束引用同一规则，generate 后核对生成 SQL 一并覆盖。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24年电商行业实战经验，专注将AI能力落地于真实商业场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">合作咨询</a>
</div>
