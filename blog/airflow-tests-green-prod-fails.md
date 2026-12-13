---
title: "Airflow 测试全绿、生产连挂？数据管道的三个静默测试盲区"
description: "Airflow 数据管道测试全绿、生产连挂：pandas Timestamp 过不了 XCom 序列化、PG 折叠未引号列名、psycopg2 把字面 % 当占位符。三个盲区同根因，各配守门测试。"
date: 2026-12-13
tags: [Airflow, pandas, PostgreSQL, 单元测试]
authors: [cclee]
image: "/images/blog/airflow-tests-green-prod-fails-architecture.webp"
schema: FAQPage
faqs:
  - q: "Airflow XCom 的序列化机制是怎样的？pandas Timestamp 为什么存不进去？"
    a: "XCom 默认走 JSON 序列化，只认 JSON 标准类型，pd.Timestamp 这类对象在 push 的瞬间就抛 TypeError——我们 11-27 那次两店生产 run 全挂在这一步。时点列在 SQL 端统一 ::date 出即可；NaN 在同一条路上也炸过，json.dumps(allow_nan=False) 连 NaN/Infinity 一起拒。"
  - q: "Airflow 任务静默失败有哪些预警信号？"
    a: "三个信号：应用日志表里 trace 中断且没有 error 行，说明异常发生在 catch 之外；报告内容凭空少一节，多半是 KeyError 被兜底逻辑吞掉；秒挂的任务 run 时长却接近重试间隔（我们那次约 304 秒，是 5 分钟 retry_delay 撑出来的，不是查询超时）。"
  - q: "psycopg2 参数化 SQL 里的 % 报 IndexError: tuple index out of range 怎么解决？"
    a: "把字面 % 写成 %%。LIKE 'rv:%' 里那一个 % 会被 psycopg2 当占位符解析，占位符 2 个、实参 1 个，execute 当场报 IndexError。注意：不传实参的 execute 不解析 %，这条坑只在带参路径触发。"
---

在一条 Airflow 编排的电商分析管道里，同一类事故两周内上演了三次：测试与离线重放全绿，一进生产就挂。

在开发 [AI运营](/docs/ai-analytics) 时踩到这三个盲区——基于大语言模型的电商智能分析系统，Airflow DAG 从 SQL 取数、经 pandas 处理，结果经 XCom 交给 LLM 生成分析报告。

## TL;DR

三次事故对应三个测试替身：离线重放脚本不经 XCom 序列化，单测 fixture 的列名形状不经 PostgreSQL 标识符折叠，stub cursor 不经 psycopg2 的 % 占位符解析——替身替掉的那一层，恰好就是生产出事的那一层。

修法成对出现：时点列在 SQL 端 `::date` 出、列名契约统一小写并用生产列形跑回归、字面 % 写成 `%%`；再配一条纪律——新查询路径上线首日盯一次真实绑定执行。

## 三次事故，同一个剧本

两周里三次「测试全绿、生产连挂」，报错各不相同，剧本完全一致：测试走的是替身路径，生产第一次踩到真实路径就出事。

```text
2026-11-27  新查询模板上线当天，两店生产 run 全挂
            TypeError: cannot serialize object of type pandas.Timestamp
2026-11-29  报告页面「商品级分析」整节消失，无任何报错，测试全绿
2026-12-09  每日定时回填 DAG 开始连败，连挂 5 天后才定位
            IndexError: tuple index out of range
```

三个事故分属三个模块、三种报错形态：有秒崩的 TypeError，有无声的内容丢失，也有连挂五天的调度失败。把它们放在一起看，测试侧的表现一模一样——全绿。

## 场景一：SQL 输出列混进 timestamp，XCom 推送即崩

pandas 的 Timestamp 不是 JSON 类型，XCom 序列化在 push 的瞬间直接抛 TypeError——SQL 输出列里只要混进一个 datetime 型，下游必挂。

新模板有一条「停投记忆时点」查询，两个子查询做 UNION：一列输出 `date`，另一列输出 `timestamp`。PostgreSQL 对 date ⊕ timestamp 的 UNION 会统一成 timestamp。这个 timestamp 流进 pandas，再 `to_dict('records')`，每行就带着一个 `pd.Timestamp` 对象：

```python
import pandas as pd

df = pd.read_sql(sql, conn)          # 时点列被读成 pd.Timestamp
records = df.to_dict("records")      # Timestamp 混进结果对象
ti.xcom_push(key="result", value=records)
# TypeError: cannot serialize object of type pandas.Timestamp
```

上线当天两店的生产 run 全挂在 `xcom_push` 这一行。而测试侧为什么全绿？两个条件叠加：

1. 既有查询的输出列全是 `date` / `text` / `numeric`——`date` 本来就能过 XCom 的 JSON 序列化，这条模板是第一个输出 datetime 型的；
2. 离线重放脚本根本不经 XCom，序列化这一层在测试路径上不存在。

解法修在 SQL 端，单点 cast：

```sql
SELECT mem_time::date FROM pause_memory   -- 时点一律以 date 出
```

processor 侧只做 `str()[:10]` 截取，语义零变化。XCom 对类型的要求不止这一条——此前 pandas 的 NaN 就在同一个位置挂过一次：[Airflow XCom 报 Out of range float values are not JSON compliant？pandas NaN 惹的祸](/blog/airflow-xcom-nan-not-json-compliant)。

## 场景二：未加引号的列名，被 PostgreSQL 折叠成小写

PostgreSQL 会把未加引号标识符里的 ASCII 大写折叠成小写——SQL 里写 `商品ID`，返回的列名实际是 `商品id`；大小写一对不上就是 KeyError，而 KeyError 被 except 吞掉时，连报错都不会有。

写这条查询时列别名没加引号：

```sql
SELECT a.商品ID FROM order_detail a;    -- 未加引号
-- 实际返回列名：商品id（ID 两个 ASCII 大写被折叠，中文不受影响）

SELECT a."商品ID" FROM order_detail a;  -- 加双引号才保留原形
```

处理器按大写读列：

```python
df["商品ID"]   # KeyError —— 实际列名是小写的 商品id
```

真正让事故升级的是兜底逻辑：读列的函数外面有一层 `except`，KeyError 被吞掉后转进兜底文本分支。于是生产表现不是崩溃，而是「报告页面只剩停投下跌一节，商品级分析和决策整段消失」——无报错的静默丢失，比崩溃更难发现。

测试全绿同样有据可查：fixture 里的列名形状是大写的 `商品ID`，跟处理器想读的名字一致；新加的测试又只断言 SQL 字符串里包含列名，没有实跑读列的函数。两层假象叠起来，离线全绿、生产必挂。

解法两步：读列统一改小写，对齐列名契约；SQL 别名含 ASCII 字母时直接写小写，杜绝同一列出现大小写两种形状。再补一条用真实列形跑的回归测试：

```python
def test_reads_lowercase_columns():
    # 列形与生产返回一致：小写
    df = pd.DataFrame({"商品id": ["2026-12-01", "2026-12-02"]})
    rows = read_buyer_weeks(df)   # 内部按大写读列的话，这里直接 KeyError
```

## 场景三：SQL 里的字面 %，被 psycopg2 当成占位符

参数化执行时，psycopg2 把 SQL 文本里的每一个 % 都当占位符解析——`LIKE 'rv:%'` 里那一个字面 %，会让占位符比实参多一个，execute 当场抛 `IndexError: tuple index out of range`。

出事的是每日定时回填 DAG 里一条带前缀过滤的参数化 SQL：

```python
cur.execute(
    "SELECT * FROM effect_rows WHERE key LIKE 'rv:%'",
    (run_id,),                      # 1 个实参
)
# psycopg2 把 'rv:%' 的 % 当第 2 个占位符 → 占位符 2 个、实参 1 个
# IndexError: tuple index out of range
```

这个坑有两层迷惑。第一层是历史假象：这条路径 11-29 才引入，但 12-02 到 12-08 每天 run 都是绿的，很容易判成「突然坏」——实际上那一周根本没有数据行过定版闸门、走进这条路径，12-09 才第一次真正执行到。「此前一直全绿」不代表「此前一直正常」，只代表「此前没执行到」。

第二层是时长障眼法：任务秒挂，run 时长却有约 304 秒。那不是查询慢，是 5 分钟 retry_delay 撑出来的——先看 retry 配置再看查询，能少走一步弯路。

测试同样全绿：单测里的 stub cursor 不会解析占位符，离线重放也不走 psycopg2 的真实带参绑定，这条解析规则在测试路径上同样不存在。

解法是字面 % 双写转义，外加一条静态锚断言把转义锁进测试：

```python
cur.execute(
    "SELECT * FROM effect_rows WHERE key LIKE 'rv:%%'",   # %% 才是字面 %
    (run_id,),
)

def test_rv_sql_escapes_literal_percent():
    assert "LIKE 'rv:%%'" in RV_EXISTING_SQL   # 防止以后改回去
```

定位当晚在容器里用真实 uuid 做只读验证，然后把 12-09 到 12-13 五个挂掉的 run clear 重跑，全部恢复，pandas 对象正常落库。参数化边界的另一面也踩过：Drizzle 把不该参数化的 SQL 表达式当成参数传，写入静默变成默认值——[UPSERT 写入全零？Drizzle sql 模板混用参数化值与 SQL 表达式的坑](/blog/2026/05/18/drizzle-raw-sql-expression-as-parameter)。两件事方向相反，本质相同：参数化边界两侧，哪边归 SQL、哪边归参数，得有人说了算。

## 为什么测试全绿？三个替身，绕过的都是真实绑定

三个场景的根因同构：每个测试都依赖一个替身，而替身替掉的那一层，恰好就是生产出事的那一层。

![三个测试替身各自绕过一层生产真实绑定](/images/blog/airflow-tests-green-prod-fails-architecture.webp)

离线重放绕过 XCom 序列化，单测 fixture 的列名形状绕过 PostgreSQL 标识符折叠，stub cursor 绕过 psycopg2 的占位符解析。替身本来是为了隔离外部依赖，但被隔离的如果是「生产真实绑定行为」本身，测试验证的就是一个不存在的世界。

所以判断测试可信度的标准很简单：替身替掉了哪一层，就必须有另一条测试把那一层盖回来——真实序列化、真实列形、真实绑定，至少各来一次。

## 守门测试：把替身省掉的层盖回来

三条守门纪律，对应三个场景，前两条已落成回归测试与静态断言，第三条落在约定：

1. **输出列型守门**：新增 SQL 输出列避免 timestamp/timestamptz，时点一律 `::date` 或 `to_char` 出。想再硬一点，可以对模板输出做一次真实 JSON 序列化断言，把替身缺的序列化层也盖住。
2. **列名守门**：processor 读列一律用小写名；SQL 别名含 ASCII 时直接写小写；回归测试用生产真实列形，不用 fixture 想当然的形状。
3. **绑定守门**：参数化 SQL 里的字面 % 必须 `%%` 转义，静态锚断言锁住；新查询路径上线首日盯一次真实绑定执行——首日是唯一能确认「真实路径真的通了」的窗口。

第三条最反直觉也最便宜：五连挂里每一环——静态测试、离线重放、stub 绑定——单看都合理，叠起来的缺口只有真实执行能暴露。上线首日看一眼真实 run，成本一分钟，收益是五天。

## 注意事项

<InfoBox variant="warning" title="注意事项">

- **替身引入时先回答「替掉了哪一层」**：stub、fixture、重放脚本都有价值，但被替掉的如果是生产真实绑定行为，就必须有另一条测试把它盖回来，否则测试验证的是不存在的世界。
- **「此前一直全绿」要核对路径是否真的执行到**：没执行到的路径谈不上回归，首次有数据走进新路径的那一天才是真正的上线日。
- **静默兜底必须留痕**：except KeyError 转兜底文本这类分支，至少记一条日志或告警，否则下游表现只是「内容少了一节」，排查无从下手。
- **psycopg2 的 % 解析只在带实参时发生**：不传实参的 execute 不做占位符解析，字面 % 不需要转义——别为无参查询一刀切加 `%%`，那是另一处语义污染。

</InfoBox>

## 常见问题

### Airflow XCom 的序列化机制是怎样的？pandas Timestamp 为什么存不进去？

XCom 默认走 JSON 序列化，只认 JSON 标准类型，`pd.Timestamp` 这类对象在 push 的瞬间就抛 TypeError——11-27 那次两店生产 run 全挂在这一步。时点列在 SQL 端统一 `::date` 出即可；NaN 在同一条路上也炸过，`json.dumps(allow_nan=False)` 连 NaN/Infinity 一起拒。

### Airflow 任务静默失败有哪些预警信号？

三个信号：应用日志表里 trace 中断且没有 error 行，说明异常发生在 catch 之外；报告内容凭空少一节，多半是 KeyError 被兜底逻辑吞掉；秒挂的任务 run 时长却接近重试间隔（我们那次约 304 秒，是 5 分钟 retry_delay 撑出来的，不是查询超时）。

### psycopg2 参数化 SQL 里的 % 报 IndexError: tuple index out of range 怎么解决？

把字面 % 写成 `%%`。`LIKE 'rv:%'` 里那一个 % 会被 psycopg2 当占位符解析，占位符 2 个、实参 1 个，execute 当场报 IndexError。注意：不传实参的 execute 不解析 %，这条坑只在带参路径触发。

---

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24年电商行业实战经验，专注将AI能力落地于真实商业场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">合作咨询</a>
</div>
