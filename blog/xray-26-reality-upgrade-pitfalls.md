---
title: "Xray 26.x Reality 握手失败、服务无监听？升级两道静默门"
description: "Xray 升级 26.x 后 mihomo 握手失败、服务 active 但 443 无监听？minClientVer 版本门、uTLS 剥离 MLKEM、x25519 格式变更三处叠加，附两侧配置修法与验证命令。"
date: 2026-11-28
tags: [Xray, Reality, VPS, 代理服务]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Xray 升级后 mihomo 握手报 REALITY authentication failed 怎么办？"
    a: "两道门要同时修：服务端 realitySettings 显式写 \"minClientVer\": \"1.8.0\"（26.7.11+ 不写时默认要求客户端不低于 26.3.27，而 mihomo 固定上报 1.8.2），客户端 mihomo 节点的 reality-opts 加 support-x25519mlkem768: true。只修任何一侧都会保持失败。"
  - q: "xray 显示 active 但 443 端口没有监听是什么原因？"
    a: "大概率私钥是空的：新版 xray x25519 输出字段改为 PrivateKey: 和 Password (PublicKey):（冒号后无空格，新增 Hash32 字段），脚本按老格式 Private key: 提取会拿到空串。改完配置先 xray run -test，重启后用 ss -ltnp 确认 443 在监听。"
  - q: "xray 客户端能连、mihomo 不能连，是服务端坏了吗？"
    a: "不是。minClientVer 版本门只拦截上报旧版本的客户端，xray 客户端如实上报自己的新版本号所以能过门；mihomo 恒定上报 1.8.2 才被拦。「有一个客户端能通」不能推出服务端无问题。"
---

在 VPS 上把 Xray 升级到 26.x 并轮换 Reality 密钥后，所有 mihomo 客户端握手开始报 `REALITY authentication failed`，xray 客户端却一切正常；紧接着换新密钥，服务又变成 systemctl 显示 active、443 端口无人监听。两个现象指向同一个版本的两个静默行为变化。

这是在维护自己 VPS 上的代理网关时踩到的——Xray 26.x 的这两处行为都没有写在更新日志的显眼位置，表象（客户端认证失败、服务 active）与真相（版本门、空私钥）完全脱节。

## TL;DR

两个坑各有一道静默门，解法都是「配置 + 验证」两步：

- **握手失败**是两道版本门叠加，单修任一门都不过：Xray v26.7.11+ 服务端不写 `minClientVer` 时默认要求客户端不低于 26.3.27，而 mihomo 握手固定上报 1.8.2（维护者 wontfix）；同时 mihomo 的 uTLS fork 会剥离 X25519MLKEM768 密钥交换，被 26.x 指纹过滤拒绝。修法 = 服务端显式写 `"minClientVer": "1.8.0"`，客户端节点加 `support-x25519mlkem768: true`。
- **active 但无监听**是新版 `xray x25519` 输出格式变了：字段改为 `PrivateKey:` / `Password (PublicKey):`（冒号后无空格，新增 Hash32），按老格式 `Private key:` grep 提取到空串，空私钥写进配置后服务照常启动但 Reality 无密钥可用。修法 = 换提取模式，`xray run -test` 通过后再 restart，重启后 `ss -ltnp` 验证监听。

## 场景一：Reality 握手失败？两道版本门叠加

mihomo 客户端连 Xray 26.x Reality 节点报 `REALITY authentication failed`、xray↔xray 客户端却完全正常，根因是服务端与客户端各有一道独立的版本门，只修任何一道都保持失败。

### 现象

所有基于 mihomo 内核的客户端连这个节点全部失败，日志里刷同一句认证错误：

```text
REALITY authentication failed
```

同一节点换成 xray 内核的客户端测试，204 探活正常通过。节点配置（地址、公钥、shortId、指纹）逐项核对过，没有抄错。

### 排查弯路

方向一开始完全被带偏：xray↔xray 能通，说明服务端「看起来」是好的，于是先怀疑客户端。两步单修都试过：

1. 服务端降级到 25.5.16——无效；
2. 服务端显式写上 `minClientVer`——还是失败。

两招各自单独修都不管用，才确认这是两道独立的门，必须同时过。

### 根因：两道门，AND 关系

**门 1（服务端版本门）**：Xray v26.7.11 起，服务端不写 `minClientVer` 时默认要求客户端版本不低于 26.3.27。mihomo 握手时固定上报 1.8.2，远低于这个线，直接被拒——维护者明确 wontfix（见 [MetaCubeX/mihomo#2967](https://github.com/MetaCubeX/mihomo/issues/2967)）。

**门 2（客户端指纹门）**：mihomo 内置的 uTLS fork 会剥离 ClientHello 里的 X25519MLKEM768 密钥交换，而 26.x 的指纹过滤会直接拒绝缺这个算法的握手（见 [XTLS/Xray-core#6477](https://github.com/XTLS/Xray-core/issues/6477)）。

两道门是 AND 关系：服务端放行了，客户端密钥交换不完整照样被拒；客户端修好了，服务端版本门没开也进不来。

### 解决方案

服务端 config.json，在 `realitySettings` 里显式放宽版本门：

```json
"realitySettings": {
  "minClientVer": "1.8.0"
}
```

客户端 mihomo profile，节点声明支持 MLKEM 密钥交换：

```yaml
proxies:
  - name: "vps-reality"
    type: vless
    server: your.server.com
    port: 443
    udp: true
    uuid: "你的UUID"
    flow: xtls-rprx-vision
    tls: true
    servername: your.server.com
    client-fingerprint: chrome
    reality-opts:
      public-key: "你的base64公钥"
      short-id: "01"
      support-x25519mlkem768: true
```

两侧同时改完后握手恢复（服务端最终停在 26.11.9）。有个运维纪律跟着这条坑一起定下来：换 Reality 密钥是多点同步操作——服务端 config 加上所有引用该节点的客户端 profile，本例是 4 处，漏一处就是「部分客户端突然失联」。

### 为什么 xray↔xray 正常会误导

版本门只拦截上报旧版本的客户端。xray 自家客户端如实上报自己的版本号，轻松过门；mihomo 恒定上报 1.8.2 才中枪。所以「有一个客户端能通」验证不了服务端健康，排查 Reality 认证失败时要专门用 mihomo 内核的客户端复测。

## 场景二：xray 服务 active 但 443 无监听？x25519 输出格式变了

systemctl 显示 active、443 端口不通、config 检查报 `empty privateKey`，根因是新版 `xray x25519` 改了输出格式——按老格式 grep 的脚本提取到的是空私钥。

### 现象

轮换 Reality 密钥后：

```text
systemctl status xray   → active (running)
ss -ltnp | grep 443     → 无输出（端口不通）
日志/配置检查            → empty privateKey
```

服务进程活着，Reality 却完全没有在工作。

### 根因

新版 `xray x25519` 的输出长这样：

```text
PrivateKey:xxxxxxxx
Password (PublicKey):xxxxxxxx
Hash32:xxxxxxxx
```

和老格式的区别有两处：字段名从 `Private key:` 变成 `PrivateKey:`（`Password (PublicKey):` 是新的公钥字段名），且冒号后不再有空格，另外多了 Hash32 字段。按老格式写 `grep "Private key:"` 的提取脚本会抓不到任何行，提取出空串；空私钥写进 config 后，xray 照常启动、进程状态 active，但 Reality 没有私钥可用。

### 解决方案

```bash
# 生成密钥，认准新字段名
xray x25519

# 提取：按新字段名 grep；冒号后无空格，用 cut 而不是 awk
PRIVATE_KEY=$(xray x25519 | grep '^PrivateKey:' | cut -d: -f2-)
PUBLIC_KEY=$(xray x25519 | grep '^Password (PublicKey):' | cut -d: -f2-)

# 写入 config 后，先测试再重启
xray run -test -c /usr/local/etc/xray/config.json
systemctl restart xray

# 「active」不算数，必须看到监听
ss -ltnp | grep ':443'
```

这套「生成 → 提取 → `-test` → restart → `ss` 验监听」的流程从此固定下来：任何一步失败就停，不让空私钥上生产。

<InfoBox variant="warning" title="注意事项">

- 「服务 active」不等于「监听存在」，更不等于 Reality 在工作；重启后必须 `ss -ltnp` 核验 443。
- `xray run -test` 是唯一能在启动前暴露 `empty privateKey` 的关卡，跳过它等于把配置问题直接带上生产。
- mihomo 侧的 `support-x25519mlkem768` 是版本敏感键，mihomo 内核太旧的客户端加了也不生效，升级内核再试。
- Reality 认证失败的排查要覆盖两侧四道检查：服务端 minClientVer、客户端 MLKEM 键、客户端 mihomo 版本、密钥是否同步到位。

</InfoBox>

## 常见问题

### Xray 升级后 mihomo 握手报 REALITY authentication failed 怎么办？

两道门要同时修。服务端在 `realitySettings` 里显式写 `"minClientVer": "1.8.0"`——26.7.11+ 不写时默认要求客户端不低于 26.3.27，而 mihomo 固定上报 1.8.2；客户端在节点 `reality-opts` 里加 `support-x25519mlkem768: true`。只修任何一侧都会保持失败。

### xray 显示 active 但 443 端口没有监听是什么原因？

大概率私钥是空的。新版 `xray x25519` 输出字段改为 `PrivateKey:` 和 `Password (PublicKey):`（冒号后无空格，新增 Hash32），按老格式 `Private key:` 提取会拿到空串。改完配置先 `xray run -test`，重启后用 `ss -ltnp` 确认 443 在监听。

### xray 客户端能连、mihomo 不能连，是服务端坏了吗？

不是。`minClientVer` 版本门只拦截上报旧版本的客户端，xray 客户端如实上报自己的新版本号所以能过门，mihomo 恒定上报 1.8.2 才被拦。「有一个客户端能通」不能推出服务端无问题。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24年电商行业实战经验，专注将AI能力落地于真实商业场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">合作咨询</a>
</div>
