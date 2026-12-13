---
title: "ssh 远程执行 psql 报语法错误？本地引号在参数重组时全丢"
description: "ssh 把命令参数按空格重组交远端 shell 二次解析，本地引号全丢，SQL 括号被当子 shell 语法直接崩——本地 POSIX 单引号安全引用拼整串一次交 ssh，psql 报错不得静默"
date: 2026-12-13
tags: [SSH, PostgreSQL, 运维脚本]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "ssh 远程执行带引号的命令为什么会丢引号？"
    a: "引号经过两次解析：本地 shell 先剥掉一层，ssh 客户端把剩余参数按空格重新拼成一个字符串，远端登录 shell 再完整解析一次——本地引号在第一次解析时已消耗，不会出现在远端收到的串里。"
  - q: "怎么在 ssh 里安全传一段带引号的 SQL 给 psql？"
    a: "本地用 POSIX 单引号安全引用（内部每个 ' 转成 '\\''）把 SQL 拼成整串一次交 ssh，psql 侧加 -v ON_ERROR_STOP=1 让报错可见；验证时先 ssh 远端 echo 复现重组结果，确认通道再调 SQL。"
---

在一个 Node.js + PostgreSQL 服务的部署脚本里，用 ssh 在远端容器内跑 psql 做部署记账查询：本地语法正确的 SQL 到了远端被当成 shell 语法直接报错；更危险的一次，psql 报错被静默吞掉，账本读取伪装成「空账本」，增量部署误判「待应用迁移 = 全部」。

## TL;DR

ssh 不透传引号：本地 shell 先剥一层，ssh 把剩余参数**按空格重新拼接**成一个字符串交给远端登录 shell **再解析一次**——本地写的 `"select (count(*))"` 到远端变成裸的 `select (count(*))`，括号被远端 shell 当子 shell 语法。解法：本地做 POSIX 单引号安全引用（内部 `'` 转成 `'\''`）拼出**整串一次**交 ssh；psql 侧加 `-v ON_ERROR_STOP=1`，报错必须可见。

## 问题现象

```bash
ssh host sudo docker exec -i pg psql -c "select (count(*)) from t"
# 远端返回: syntax error near unexpected token `('
```

两个加重后果的伴生现象：

1. 带嵌套引号的记账 INSERT 同样崩，本地怎么换引号写法都过不去
2. 同通道里若 psql 的报错被静默，账本查询失败伪装成「空账本」——增量部署据此把待应用误判为全部迁移，**迁移被重复直灌**

另有一个独立坑容易混进来：PG16 对限定名（`schema.table`）引用的 schema 缺失，报的也是 `relation "x.y" does not exist`（表级错误而非 schema 级），不能按错误级别反推 schema 是否存在。

## 根因：ssh 的参数重组与远端二次解析

ssh 客户端把命令行剩余参数用空格 join 成**一个字符串**发给远端；远端登录 shell 对这个字符串做一次完整解析。本地引号在第一次解析时已被消耗，重组串里不会有它们：

```text
本地: ssh host psql -c "select (count(*))"
  → 本地 shell 解析出 3 个参数: [psql] [-c] [select (count(*))]
  → ssh 空格重组: psql -c select (count(*))
  → 远端 shell 再解析: ( … ) 被当成子 shell 语法，报错
```

排查弯路：一开始怀疑是 psql 转义或 docker exec 的问题，单引号、双引号、转义符换了个遍都失败——直到在远端直接 `echo` 复现重组结果，才看清是 ssh 通道层的两次解析，跟 psql 无关。

## 解决方案

1. 本地 POSIX 单引号安全引用，拼整串一次交 ssh：

```bash
sq() { # POSIX 单引号安全引用：内容里每个 ' 转成 '\''
  local s=$1 q="'"
  printf "'%s'" "${s//$q/$q\\$q$q}"
}

sql="select (count(*)) from migrations where applied = true"
ssh host "sudo docker exec pg psql -v ON_ERROR_STOP=1 -c $(sq "$sql")"
```

这个写法在 bash 3.2、bash 5.x 与远端 sh 回环行为一致。

2. psql 报错不得静默：`-v ON_ERROR_STOP=1` + 输出判读，查询失败即中止部署；唯一允许的「空结果」是明确识别的首次空账本（仅 stderr 含 `does not exist` 时按空表处理，其余错误一律中止）。

3. 验证方法：先证明通道再调 SQL——`ssh host echo $(sq "$sql")` 看远端实际收到的字符串，与本地预期逐字对齐后再接 psql。

<InfoBox variant="warning" title="注意事项">

带括号、嵌套引号、`$` 变量的 SQL 或命令走 ssh，一律先本地安全引用再拼接。PG16 的 `relation "x.y" does not exist` 是表级报错，判断 schema 存在性要另查 `information_schema` 或 `\dn`，别按错误级别猜。

</InfoBox>

psql 报错被静默吞掉是比丢引号更高频的坑，同族处理见 [psql 报错却静默成功：rc 恒 0、输出空，加 ON_ERROR_STOP](/blog/psql-silent-error-exit-0)；同类「远端拼命令被解析坏」在阿里云云助手上也出现过，见 [阿里云云助手下发文件损坏：RunCommand 别用 heredoc 拼代码](/blog/aliyun-runcommand-heredoc-parse-error)。

## 常见问题

### ssh 远程执行带引号的命令为什么会丢引号？

因为引号要过两次解析：本地 shell 解析一次（剥掉引号、拆参数），ssh 客户端把参数按空格重组为一个字符串，远端 shell 再完整解析一次。ssh 只有一个字符串通道，本地的引号结构无法原样送达——任何依赖本地引号成组传递的写法都会在远端散架。

### 怎么在 ssh 里安全传带引号的 SQL 给 psql？

本地 POSIX 单引号安全引用（内容里每个 `'` 转成 `'\''`）拼整串一次交 ssh，psql 加 `-v ON_ERROR_STOP=1`。上线前用 `ssh host echo $(sq "$sql")` 验证远端收到的就是本地看到的原串。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24年电商行业实战经验，专注将AI能力落地于真实商业场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">合作咨询</a>
</div>
