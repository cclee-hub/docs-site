---
title: "Claude Code 里 cd/grep/sleep 不按预期跑？三个隐蔽行为"
description: "Claude Code 会话三个隐蔽行为：cd 只在整条命令成功后保留、grep 被 ugrep 包装致假读数、前台 sleep 被禁；显式 cd 前缀、command grep -a、sleep 挪进远端 ssh 绕开。"
date: 2026-12-09
tags: [Claude Code, CLI, AI 工作流]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Claude Code 为什么我 cd 之后下一条命令又回到原目录？"
    a: "会话内的 cd 只在整条命令成功后才保留目录状态：多步命令里 cd 成功但后续任一步失败，目录即回退。规避方式是每条多步命令显式写 cd 加绝对路径前缀（如 cd /path/to/project &&），验收命令逐条单独跑、不串分号与 &&。"
  - q: "Claude Code 的 grep 结果可信吗？"
    a: "不完全可信：会话内 grep 被 shell 快照替换为 ugrep 包装函数，不是系统 BSD grep——-c 在部分文件上静默无输出（rc=1），含特殊字节的文件误报 Binary matches 漏计数。部署断言、验收脚本等要精确读数的场景一律用 command grep -a 调真 grep。"
  - q: "Claude Code 常用命令有哪些？"
    a: "核心是自然语言指令加斜杠命令（/help、/clear、/compact 等），底层执行走 Bash 工具。注意会话 shell 不是裸 shell：cd 的持久化、grep 的包装替换、前台 sleep 被禁都是实测过的隐蔽行为，写自动化脚本时要用显式绝对路径与 command 前缀。"
---

三个独立排查、独立结论的行为，单看每一个都像「命令坏了」：cd 明明执行成功，下一条命令却回到了原目录；grep 数出来的文件数对不上；sleep 直接被拒绝执行。共性只有一个——会话里的 shell 不是你以为的那只裸 shell。

在开发 [CCLee 任务栈](/docs/task-stack) 的自动化工作流时，这三个行为轮番出场——任务管理与进度追踪贯穿每天的会话操作。

## TL;DR

Claude Code 会话内三个隐蔽行为：① `cd` 只在整条命令成功后保留，任一步失败目录回退；② `grep` 被 shell 快照替换为 ugrep 包装函数，`-c` 会假读数；③ 前台 `sleep` 被禁。对策：多步命令显式 `cd <绝对路径> &&`、精确计数用 `command grep -a`、冷却等待把 sleep 挪进远端 ssh 命令内。

## 场景一：cd 在命令失败后回退

**现象**：`cd project && failing-step` 这类多步命令，cd 本身成功、后续步骤失败——下一条命令执行时，工作目录已回到会话原点，`project/` 里的相对路径全部落空。

**行为**：目录状态只在整条命令成功后才保留；链条中任一步失败，cd 的效果随失败回滚。

**处置**：多步命令显式写全前缀 `cd <绝对路径> &&`，不依赖上一条命令留下的目录状态；验收类命令逐条单独跑，不串 `;` 和 `&&`——既避免回退，也让每条命令的成败可独立归因。

## 场景二：grep 是包装函数，读数不可信

**现象**（2026-12-04 部署断言实测，两轮假读数的根因）：

- `grep -c` 在部分文件上静默无输出，退出码 1——像「没有匹配」
- 含特殊字节的文件误报 `Binary matches`，计数被漏掉
- 断言脚本按读数判断，两轮全错

**行为**：会话内 `grep` 不是系统 BSD grep，而是被 shell 快照替换成的 **ugrep 包装函数**。行为差异静默存在：你以为是 grep 的语义，实际跑的是另一套实现。

**处置**：部署断言、验收脚本等要精确读数的场景，一律 `command grep -a` 绕开包装函数、直调真 grep 并按文本流处理。日常粗筛无所谓，涉及计数与成败判断的读数必须用真 grep。

## 场景三：前台 sleep 被禁

**现象**：需要冷却等待的场景（服务重启后等端口就绪、限流后等窗口重置），前台 `sleep 120` 直接被拒绝执行。

**行为**：会话禁止前台空转等待——这不是 bug，是防呆设计，但堵死了最直觉的等待写法。

**处置**：把 sleep 挪进远端命令内：`ssh <host> 'sleep 120; curl -sf http://localhost:8080/health'`。远端侧 sleep 正常执行，命令整体返回后等待与检查结果一并取回，本机零空转。

## 三个行为一个共性：环境不是裸 shell

cd 的条件持久化、grep 的包装替换、sleep 的禁止，都不是命令本身的问题，而是会话执行环境对 shell 的改造。规律可以收敛成两条：**写依赖状态的命令时显式声明全部前提**（绝对路径、真 grep 前缀），**被禁的操作挪到不受限的执行层**（远端 ssh）。断言与验收类读数，先质疑采集端，再归因目标端。

<InfoBox variant="warning" title="注意事项">

三条行为的验证环境为 macOS 本机会话，行为细节（尤其 cd 回退的精确语义）可能随版本变化；但「会话 shell ≠ 裸 shell」这一层是结构性的，自动化脚本按「显式前提 + 绕开包装」设计不会错。断言读数异常时，先在裸终端复跑同一条命令对照。

</InfoBox>

读数先怀疑采集端还有一例：本机 curl 默认走代理出口，部署断言间歇 000 被误判源站故障——见 [curl 部署断言间歇 000？先分清代理出口与直连，再归因源站](/blog/curl-deploy-assert-proxy-or-direct)。

## 常见问题

### Claude Code 为什么我 cd 之后下一条命令又回到原目录？

会话内的 cd 只在整条命令成功后才保留目录状态：多步命令里 cd 成功但后续任一步失败，目录即回退。规避方式是每条多步命令显式写 cd 加绝对路径前缀（如 `cd /path/to/project &&`），验收命令逐条单独跑、不串分号与 &&。

### Claude Code 的 grep 结果可信吗？

不完全可信：会话内 grep 被 shell 快照替换为 ugrep 包装函数，不是系统 BSD grep——-c 在部分文件上静默无输出（rc=1），含特殊字节的文件误报 Binary matches 漏计数。部署断言、验收脚本等要精确读数的场景一律用 command grep -a 调真 grep。

### Claude Code 常用命令有哪些？

核心是自然语言指令加斜杠命令（/help、/clear、/compact 等），底层执行走 Bash 工具。注意会话 shell 不是裸 shell：cd 的持久化、grep 的包装替换、前台 sleep 被禁都是实测过的隐蔽行为，写自动化脚本时要用显式绝对路径与 command 前缀。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24年电商行业实战经验，专注将AI能力落地于真实商业场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">合作咨询</a>
</div>
