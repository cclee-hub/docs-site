---
title: "kill 掉的 dev 服务自己回来了？tsx watch 父进程重启顶替"
description: "tsx watch 下只 kill node 子进程，watch 父进程立即重启新子进程占回端口，且新子继承父进程旧 env 缺新变量——先 ps 找父 PID 连子一起杀，杀后 lsof 复核端口清零"
date: 2026-12-13
tags: [Node.js, tsx, 调试]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "为什么 kill 掉的 node 进程马上又出现了？"
    a: "tsx watch 是常驻父进程，业务代码跑在它的 node 子进程里；只杀子进程时 watch 立即重启一个新子进程顶替。要停服必须连 tsx watch 父进程一起杀。"
  - q: "怎么彻底停掉 tsx watch 启动的 dev 服务？"
    a: "先用 ps 找到 tsx watch 父进程 PID 并与子进程一起 kill；然后 lsof -nP -iTCP:4100 -sTCP:LISTEN 复核端口清零，再跑后续脚本——否则重启出来的顶替进程会抢注端口并接走所有请求。"
---

本地集成校验前清场：把占着 `:4100` 的旧 dev 服务 kill 掉，进程没了，几秒后端口又被占回——新实例健康检查全过，但登录请求全部打到这个「顶替进程」，上游报错表象像代理配置错了。

## TL;DR

`tsx watch` 是常驻父进程，业务代码跑在它 fork 的 node 子进程里：只 kill 子进程，watch 立即重启一个新子进程占回端口，而且新子**继承父进程的旧环境变量**——后加的 `WX_API_BASE` 类覆盖变量不在其中，请求被顶替进程引去真上游。解法：`ps` 找 `tsx watch` 父 PID 与子进程一起杀；杀后 `lsof -nP -iTCP:4100 -sTCP:LISTEN` 复核端口清零，再跑后续脚本。

## 问题现象

1. kill 占用 `:4100` 的 node 进程后，端口几秒内被新进程重新占用
2. 校验脚本自起实例报 `EADDRINUSE`，或健康检查/登录全部打到那个顶替进程
3. 顶替进程走真上游报错（缺覆盖变量），表象酷似代理或代码问题

排查弯路：先怀疑代理配置与代码改动——直到画进程树才发现占端口的 node 是 `tsx watch` 的子进程，kill 的时机与重启的时机对上了：杀死的是子，复活的是父的守护逻辑。

## 根因：watch 模式的守护重启 + 环境快照

`tsx watch`（父）监听文件变化并管理业务子进程：子进程死亡 → 父进程立即 fork 新子。两个连带效应：

1. **端口回流**：新子进程继承父的启动配置，重新绑定同一端口
2. **环境陈旧**：新子的 env 来自父进程启动时的快照——你在 shell 里后来 export 的变量（如指向 mock 的 `WX_API_BASE`）不在其中，顶替进程把请求打到真上游

于是「杀进程 → 端口被占回 → 请求打错上游」三件事同源：父子结构没被整体清除。

## 解决方案

1. 清场命令：找父杀父，连子一起清：

```bash
# 找 tsx watch 父进程及其子进程
ps -eo pid,ppid,command | command grep -a '[t]sx watch'

# 按拿到的父 PID 精确杀（连子）
kill <父PID> <子PID>
```

2. 复核再跑：端口清零后才启动新实例或跑校验脚本：

```bash
lsof -nP -iTCP:4100 -sTCP:LISTEN   # 期望无输出
```

3. 预防：dev 服务改由脚本统一启停（起时记 PID、停时 kill 整棵树），避免手工 kill 子进程的半清场状态。

<InfoBox variant="warning" title="注意事项">

顶替进程最危险的点不在 EADDRINUSE，而在它**用旧环境继续服务**：健康检查全绿、请求打到真上游，测试结果全被污染。清场后先打一发请求确认打到的是预期实例（看日志或版本头），再开跑校验。环境变量是启动快照——改了 env 必须整体重启父进程。

</InfoBox>

端口被占回来的另一族场景——WSL2/Docker 侧端口静默占用——见 [WSL2 + Docker 两个网络坑：端口被静默占用](/blog/2026/05/09/wsl-docker-postgresql-port-conflict)。

## 常见问题

### 为什么 kill 掉的 node 进程马上又出现了？

因为业务 node 只是 `tsx watch` 的子进程，watch 父进程有守护重启逻辑：子进程退出立即 fork 新子。kill 子进程等于给 watch 发了个「重启信号」。停服必须 kill 父进程（连带子进程）。

### 怎么彻底停掉 tsx watch 启动的 dev 服务？

`ps -eo pid,ppid,command` 找到 `tsx watch` 父 PID，连同子进程一起 kill；`lsof -nP -iTCP:<端口> -sTCP:LISTEN` 复核清零后再跑后续脚本。只要 watch 父进程还活着，任何只针对子进程的清理都会被顶替。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24年电商行业实战经验，专注将AI能力落地于真实商业场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">合作咨询</a>
</div>
