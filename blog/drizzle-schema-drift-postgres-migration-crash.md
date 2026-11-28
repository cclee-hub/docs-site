---
title: "数据库从零重建后服务首启即崩？Drizzle 迁移链 schema 漂移排查"
description: "生产库有 tenant_id 列且 NOT NULL，90 个迁移文件却无一处定义它——drizzle push 直推的 schema 漂移让从零重建首启即崩。手动 ADD COLUMN 补列，按拓扑顺序重放。"
date: 2026-11-28
tags: [Drizzle, PostgreSQL, 数据库迁移]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "数据库迁移失败怎么办？"
    a: "先查生产库 information_schema.columns，与迁移文件逐列对比找出漂移列；手动 ADD COLUMN IF NOT EXISTS 补列让服务先恢复，再把列定义补回迁移链。本文案例中 tenant_id 在生产库存在且 NOT NULL、90 个迁移文件零定义，补列后服务即正常启动。"
  - q: "数据库迁移失败怎么回事？"
    a: "常见原因有三类：迁移文件与生产库 schema 漂移、多仓迁移交错依赖、迁移语句假设列已存在。本文案例三条全占——2 个仓库合计 90 个迁移文件、至少 3 处跨仓依赖，任何一个仓库单独按序号执行都会失败。"
  - q: "数据库迁移需要注意的问题？"
    a: "一是不用 drizzle-kit push 直推生产库（改库不留迁移记录）；二是引用列的 ALTER 语句先用 ADD COLUMN IF NOT EXISTS 兜底；三是多仓项目先梳理跨仓依赖、记录拓扑应用顺序，不要依赖文件序号顺序。"
---

在一个 Drizzle ORM + PostgreSQL 的多服务项目里，用迁移链从零重建数据库时，服务首次启动即崩——INSERT 报 tenant_id 列不存在，而生产库里这列活得好好的。记录根因与解法。

## TL;DR

生产库与迁移文件发生了 **schema 漂移**：`ai_analysis_results.tenant_id` 在生产库存在且 NOT NULL，但两个仓库合计 90 个迁移文件里没有任何一处定义它。从零重建出的库缺这一列，凡引用它的迁移语句失败，服务首启即崩。最小修复是手动 `ADD COLUMN` 补列止血；根治是把列定义补回迁移链，并让两个互相依赖的仓库按拓扑顺序应用。

## 问题现象

迁移链全部跑完、未报致命错误，建出的数据库里却没有服务代码需要的列——服务首启即崩。完整过程：

1. 新建空库，按序号依次执行两个仓库的迁移文件；
2. 执行阶段有语句报「列不存在」，跳过后其余迁移正常跑完；
3. 服务启动，第一条写入即失败：

```sql
ERROR:  column "tenant_id" of relation "ai_analysis_results" does not exist
```

换句话说：迁移全部执行完，数据库结构和迁移文件对不上——这就是常说的 schema drift（schema 漂移）。

第一反应是翻迁移文件找漏网之鱼。两个仓库 41 + 49 共 90 个 SQL 文件过完，涉及 `tenant_id` 的语句只有三类：`SET NOT NULL`、建索引、**别的表**的 `ADD COLUMN`。`ai_analysis_results` 自己的 `ADD COLUMN tenant_id`，一处都没有。再查生产库的 `information_schema.columns`：这列在，uuid 类型，NOT NULL 都上了。

## 根因：schema 漂移——迁移文件从没定义过这一列

漂移最可能的成因是早期用 `drizzle-kit push` 直推生产：push 对比当前 schema 直接改库，**不生成迁移记录**。这列就是那个阶段直接推上生产的——迁移链无定义、生产库有实体，这是最合理的解释。后续手写的迁移以漂移后的生产库为基准，把「假设已存在」写进了语句而不自知，90 个迁移文件把漂移固化成了「正式历史」。

引用这列但从不定义它的语句，真实存在三处：

```sql
-- ai-dag/001_baseline.sql:343 建表 ai_analysis_results：列清单里没有 tenant_id

-- ai-dag/007_ai_analysis_results_multitenancy.sql（2026-06-01）：直接 SET NOT NULL
ALTER TABLE data_1688.ai_analysis_results ALTER COLUMN tenant_id SET NOT NULL;

-- ai-dag/011：直接在 tenant_id 上建索引
CREATE INDEX IF NOT EXISTS idx_ai_analysis_results_period
  ON data_1688.ai_analysis_results (shop_id, tenant_id, period_type, period_start);
```

从零重建时的连锁反应：001 建表没有这列 → 007 的 `SET NOT NULL` 报列不存在 → 011 的索引同因失败 → 链跑完，库还是没这列 → 服务首启即崩。

### 单仓顺序应用必炸：跨仓迁移交错依赖

比缺列更麻烦的是：两个仓库的迁移文件各自按序号排号，依赖却横跨仓库。逐文件核对出三处：

| 迁移文件 | 引用了什么 | 真实出处 |
|---------|-----------|---------|
| analytics/0002 | `daily_shop_report` 表 | `ai-dag/001_baseline.sql:714` 才建这张表 |
| ai-dag/002 | 生成列引用中文列名「广告roi」「老客占比」 | `analytics/0011` 恰好把这批中文列改名为英文（「支付金额」→`pay_amt` 等） |
| ai-dag/007、011 | `ai_analysis_results.tenant_id` | 90 个迁移文件里零定义 |

顺序就此死锁：`analytics/0002` 必须排在 `ai-dag/001` 之后，`ai-dag/002` 又必须排在 `analytics/0011` 之前——任何一个仓库单独从头到尾按序号跑，都会在某个文件上炸。可行路径只有多轮容忍失败重放：按依赖关系粗排两仓先后，循环「执行一轮 → 记下失败文件 → 下轮只跑未成功的」，直到没有文件再成功。失败原因始终只有一类：依赖的表或列还没被另一个仓库的前序文件建出来。

## 解决方案：诊断漂移、手动补列、按拓扑顺序重放

最小修复路径三步：诊断漂移 → 手动补列止血 → 把列定义补回迁移链根治。

**第一步：诊断漂移。** 拿生产库实际列清单和迁移文件对账：

```sql
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'data_1688' AND table_name = 'ai_analysis_results'
ORDER BY ordinal_position;
```

再 `grep -rn "ADD COLUMN" migrations/` 逐列核对：生产库有、迁移链没有的列，就是漂移列。

**第二步：手动补列，让服务先起来。**

```sql
ALTER TABLE data_1688.ai_analysis_results
  ADD COLUMN IF NOT EXISTS tenant_id uuid;
ALTER TABLE data_1688.ai_analysis_results
  ALTER COLUMN tenant_id SET NOT NULL;
```

补列后重放迁移，服务正常启动。这一步是止血：迁移链本身仍然缺这列的正式记录。

**第三步：根治，把列定义补回迁移链。** 在建表的迁移（本文案例是 baseline）之后补一条带 `ADD COLUMN IF NOT EXISTS` 的迁移，让从零重建也能得到完整 schema；动手前先确认这张表的 DDL 归哪个仓库管，别补错仓库。坦白说，本文撰写时这一步在我们的仓库里仍是待办事项：当前生产靠「列已在」运转，从零重建靠第一、二步的手动流程兜底。

## 注意事项

<InfoBox variant="warning" title="注意事项">

`drizzle-kit push` 的便利是一笔隐性负债：push 直接改库、不生成迁移记录，漂移当时零报错，账单在下一次从零重建时一次性送达。两件事建议常态化：schema 变更一律走 generate/migrate 留痕，push 只留给本地实验；引用列的迁移语句（`SET NOT NULL`、建索引）写成 `ADD COLUMN IF NOT EXISTS` 打头，把「假设已存在」变成显式依赖。Drizzle 迁移链的静默坑不止漂移一种——`drizzle-kit migrate` 退出 0 但表没建（journal 与表结构脱节）的排查见 [drizzle-kit migrate 表没建？journal 静默跳过与迁移属主排查](/blog/drizzle-kit-migrate-silent-skip)；迁移报成功却没执行（journal 水位压住后续迁移）见 [drizzle 迁移报成功却没执行？journal 水位与漏登记两个静默坑](/blog/drizzle-journal-future-timestamp-silent-skip)。

</InfoBox>

## 常见问题

### 数据库迁移失败怎么办？

先查生产库 `information_schema.columns`，与迁移文件逐列对比找出漂移列；手动 `ADD COLUMN IF NOT EXISTS` 补列让服务先恢复，再把列定义补回迁移链。本文案例中 `tenant_id` 在生产库存在且 NOT NULL、90 个迁移文件零定义，补列后服务即正常启动。

### 数据库迁移失败怎么回事？

常见原因有三类：迁移文件与生产库 schema 漂移、多仓迁移交错依赖、迁移语句假设列已存在。本文案例三条全占——2 个仓库合计 90 个迁移文件、至少 3 处跨仓依赖，任何一个仓库单独按序号执行都会失败。

### 数据库迁移需要注意的问题？

一是不用 `drizzle-kit push` 直推生产库（改库不留迁移记录）；二是引用列的 ALTER 语句先用 `ADD COLUMN IF NOT EXISTS` 兜底；三是多仓项目先梳理跨仓依赖、记录拓扑应用顺序，不要依赖文件序号顺序。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24年电商行业实战经验，专注将AI能力落地于真实商业场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">合作咨询</a>
</div>
