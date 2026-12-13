---
title: "部署连发 SSH 间歇被断？sshd MaxStartups 撞上爆破扫描"
description: "部署一分钟内连发约 10 个 ssh 偶发 connection reset 且重试位置随机——公网爆破占满 sshd 默认 10:30:100 未认证槽；部署全程 ControlMaster 单连接复用"
date: 2026-12-13
tags: [SSH, 服务器安全, 运维]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "部署脚本连发 ssh 报 connection reset by peer 是什么原因？"
    a: "服务器 sshd 的 maxstartups（默认 10:30:100）只放 10 个未认证连接槽，公网爆破扫描每秒多条 preauth 尝试把槽占满后，正常连接被按概率 drop，日志出现 beginning MaxStartups throttling；哪条连接被断取决于当时槽位占用，所以重试位置随机。"
  - q: "PerSourceMaxStartups 和 MaxStartups 有什么区别？"
    a: "MaxStartups 是全局未认证槽限制（10:30:100 = 第 10 条起以 30% 概率 drop、100 条全拒）；PerSourceMaxStartups 按单一来源 IP 限未认证连接数，Ubuntu 8.9p1 已回移植该选项。设 6 低于全局门槛，爆破方占满自己 IP 的额度也锁不住别人。"
---

在一台长期暴露公网的共用云服务器上部署 Node.js 服务时，部署脚本一分钟内连发约 10 个 ssh 连接（备份、暂存、rsync×3、预演、落位、校验），偶发 `connection reset by peer` 中止，且中止的位置每次不同。

## TL;DR

sshd 默认 `maxstartups 10:30:100` 只给 10 个未认证连接槽；这台服务器长期被爆破扫描，每秒多条 preauth 尝试占满槽位，部署的连发 ssh 撞上概率 drop 被随机断连。解法两件：部署脚本全程 **ControlMaster 单连接复用**（socket 按 PID，EXIT trap 关闭）；服务器侧设 `PerSourceMaxStartups 6` 按来源 IP 限未认证连接，不动全局 MaxStartups。

## 问题现象

1. 部署脚本偶发 `connection reset by peer`，重试位置随机——有时断在备份，有时断在校验
2. 单连接的手工操作从不失败，只有连发段出事
3. 服务器侧实查：auth log 里持续出现爆破扫描（每秒多条 preauth 尝试），并有 `beginning MaxStartups throttling`、`drop connection #N … past MaxStartups`；`sshd -T` 显示 `maxstartups 10:30:100`（默认值），fail2ban 未装、ufw inactive

排查弯路：一开始怀疑代理链路与网络抖动，甚至重写过重试逻辑——但 reset 全部集中在连发段、单连接操作零失败，这个分布指向服务器侧的连接数门控，最终在 auth log 的 `MaxStartups throttling` 行坐实。

## 根因：sshd MaxStartups 的未认证槽是全局共享资源

sshd 的 `maxstartups start:rate:full` 语义：未认证连接超过 `start`（10）后，以 `rate`（30%）概率 drop，达到 `full`（100）全拒。这个槽位池**不分来源**——爆破扫描的每条 preauth 尝试都占一个槽，正常部署的连接进来时撞上的是「概率性 drop」的盘面。

`Connection reset by peer` 与重试位置随机的组合由此而来：断不断、断哪条，取决于那一瞬间槽位被爆破方占用的情况。

## 解决方案

1. 部署侧：全程单连接复用，脚本连发全部走同一条已认证通道：

```bash
CMS="/tmp/ssh-deploy-$$"                       # socket 按 PID，并发部署互不踩
SSHOPTS="-o ControlMaster=auto -o ControlPath=$CMS -o ControlPersist=600"
cleanup() { ssh -O exit -S "$CMS" host 2>/dev/null || true; }
trap cleanup EXIT                              # 成功失败都关，不留半开连接

ssh $SSHOPTS host 'mkdir -p /tmp/deploy'
rsync -e "ssh $SSHOPTS" -av build/ host:/tmp/deploy/   # rsync -e 同路复用
ssh $SSHOPTS host 'bash -s' < install.sh
```

实测效果：全程只建 1 条 TCP 会话，服务器侧 6 个逻辑会话只对应 1 条 ESTAB。

2. 服务器侧：按来源 IP 限未认证连接，低于全局 start 门槛：

```bash
# /etc/ssh/sshd_config.d/60-per-source.conf（改前备份 sshd_config）
PerSourceMaxStartups 6
# 校验并生效：sshd -t && systemctl reload sshd
```

实测：单 IP 占满 6 个槽后第 7 条被 close，释放 1 个名额即恢复登录；全局 `maxstartups 10:30:100` 未动，正常部署的复用通道不再参与未认证竞争。

<InfoBox variant="warning" title="注意事项">

排查顺序建议：auth log grep `MaxStartups` → `sshd -T` 看生效值 → 部署侧先做单连接复用（不依赖服务器权限）→ 需要时再加 PerSourceMaxStartups。不要第一步就去改防火墙或装 fail2ban——这个症状的根子在未认证槽竞争，不在封禁策略。

</InfoBox>

部署断言类的另一个间歇性坑——部署校验 curl 间歇返回 000，先分清代理出口与直连再归因——见 [curl 部署断言间歇 000：先分清代理出口与直连](/blog/curl-deploy-assert-proxy-or-direct)。

## 常见问题

### 部署脚本连发 ssh 报 connection reset by peer 是什么原因？

最常见的一类根因是服务器 sshd 的未认证槽被占满：公网爆破扫描持续消耗 `maxstartups` 槽位，正常连接被按概率 drop。判据是 auth log 里的 `beginning MaxStartups throttling` 与 `drop connection #N`，加上「单连接不失败、连发才失败」的分布。先上 ControlMaster 复用把连接数压到 1，多数部署场景即恢复稳定。

### PerSourceMaxStartups 和 MaxStartups 有什么区别？

MaxStartups 限的是全局未认证连接池（默认 10:30:100），不分来源；PerSourceMaxStartups 按单一来源 IP 计数，Ubuntu 8.9p1 已回移植。给共用服务器加 `PerSourceMaxStartups 6`（低于全局 start=10）可以让爆破方锁死自己而不影响别人，同时不必调大全局阈值——调大全局值等于给爆破方也开门。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24年电商行业实战经验，专注将AI能力落地于真实商业场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">合作咨询</a>
</div>
