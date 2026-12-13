---
title: "psql 报错却静默成功？rc 恒 0 输出空，加 ON_ERROR_STOP"
description: "psql 默认语句报错只写 stderr、退出码仍 0、stdout 为空，脚本判错全失效；文件管道执行一律加 -v ON_ERROR_STOP=1，让第一条失败语句立刻中断并以非零码退出。"
date: 2026-12-09
tags: [PostgreSQL, psql, 运维脚本]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "psql 执行 SQL 文件时某一句失败了会怎样？"
    a: "默认继续执行完剩余语句，退出码仍是 0，错误只写 stderr；加 -v ON_ERROR_STOP=1 后第一条失败语句即中断、退出码非零。"
  - q: "为什么 psql 报错了退出码还是 0？"
    a: "psql 默认把单条语句错误当作可继续的警告处理，不冒泡到进程退出码；ON_ERROR_STOP 打开后错误才升级为进程级失败。"
  - q: "SSH 管道调 psql 怎么保证报错可见？"
    a: "走文件管道（cat x.sql | ssh … psql）并加 -v ON_ERROR_STOP=1。实测某对账脚本的单表达式 SELECT 报 ORDER BY position 2 is not in select list，stdout 空、退出码 0，下游按「查询无结果」处理直接炸了空集。"
---

在跑一个数据库对账脚本时，某条 SELECT 语法报错，psql 退出码却是 0、stdout 完全为空——下游把空结果当成「查询无结果」，直接在空集上炸了 KeyError。

在开发 [CCLee 服务器哨兵](/docs/server-sentinel) 时踩到 psql 的一个默认行为——Linux 服务器的监控预警与备份可用性托管，覆盖性能、可用性、安全、备份四类监控。

## TL;DR

psql 默认不把语句错误升级为进程失败：错误只进 stderr，退出码保持 0，stdout 为空。走文件管道的 psql 一律加 `-v ON_ERROR_STOP=1`，第一条失败语句立即中断、退出码非零。

## 问题现象

脚本经 SSH 管道调 psql（`-t -A` 裸输出），其中一条单表达式 SELECT 写错了排序：

```sql
SELECT a, b FROM t ORDER BY 1, 2;
```

`ORDER BY` 里引用了不在 select list 中的位置，服务端报错：

```text
ERROR:  ORDER BY position 2 is not in select list
```

但脚本侧看到的是：stdout 空、退出码 0。`rc≠0` 判错逻辑完全没触发，空输出被下游当「查询无结果」消费，炸出 KeyError/空集——真正的错误信息只在 stderr 里，而 stderr 没人看。

## 根因：psql 默认不把语句错误升级为进程失败

这个「psql 报错却静默成功」的行为来自 psql 的默认容错模型：每条语句独立执行，单条报错只写 stderr，主流程继续跑完剩余语句，进程退出码保持 0。对交互式人类用户这是友好设计；对管道脚本它是静默拦截链——rc 判错、输出判空两条路全被废掉。

`ON_ERROR_STOP` 关闭时，错误不会冒泡；打开后，第一条失败语句立即终止 psql，进程以非零码退出，错误进入调用方的判错视野。

## 解决方案：文件管道一律加 -v ON_ERROR_STOP=1

```bash
cat check.sql | ssh db-host "docker exec -i <pg容器> psql -U postgres -d mydb -v ON_ERROR_STOP=1 -t -A"
```

脚本侧随之恢复两条可靠判据：

1. `rc≠0` → 执行失败，直接报错退出
2. `rc=0` 且 stdout 非空 → 真正的查询结果

### 验证：同脚本开关对照

同一个对账脚本：不加参数时，报错语句后的语句照常执行，脚本以 rc=0 收场、产出空集；加 `-v ON_ERROR_STOP=1` 后，脚本在报错语句处立即中断、退出码非零，`ORDER BY position 2 is not in select list` 进入脚本日志，下游空集 KeyError 消失。

<InfoBox variant="warning" title="注意事项">

「查询无结果」与「查询失败」必须分开判：先看退出码，再看行数。`-t -A` 这类裸输出管道尤其危险——空输出既是失败的样子也是空集的样子，没有 ON_ERROR_STOP 时两者无法区分。

</InfoBox>

## 常见问题

### psql 执行 SQL 文件时某一句失败了会怎样？

默认继续执行完剩余语句，退出码仍是 0，错误只写 stderr；加 `-v ON_ERROR_STOP=1` 后第一条失败语句即中断、退出码非零。

### 为什么 psql 报错了退出码还是 0？

psql 默认把单条语句错误当作可继续的警告处理，不冒泡到进程退出码；ON_ERROR_STOP 打开后错误才升级为进程级失败。

### SSH 管道调 psql 怎么保证报错可见？

走文件管道（`cat x.sql | ssh … psql`）并加 `-v ON_ERROR_STOP=1`。实测某对账脚本的单表达式 SELECT 报 `ORDER BY position 2 is not in select list`，stdout 空、退出码 0，下游按「查询无结果」处理直接炸了空集。

同类「报错不可见」的坑还有两处：[PostgreSQL 校验脚本三连挂？42P08、FOR UPDATE、exit 三处修法](/blog/node-pg-script-three-pitfalls)——finally 里 process.exit 截断输出，退出码同样骗人；[ssh 远程执行 psql 报语法错误？本地引号在参数重组时全丢](/blog/ssh-remote-psql-quote-loss)——管道调 psql 的引号陷阱。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24年电商行业实战经验，专注将AI能力落地于真实商业场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">合作咨询</a>
</div>
