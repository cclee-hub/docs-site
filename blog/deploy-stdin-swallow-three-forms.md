---
title: "部署脚本 rc=0 假成功？stdin 被 docker exec -i 吞掉的三个来源"
description: "远端 bash -s 读脚本时，脚本内首个 docker exec -i 把剩余脚本当 stdin 吃掉，会话静默截断退出码 0；ssh -n 与 heredoc 冲突内容到不了远端——三处 stdin 各归各位"
date: 2026-12-13
tags: [SSH, Docker, Shell, 运维]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "docker exec -i 进入容器时为什么会吞掉外层脚本的剩余内容？"
    a: "-i 把宿主侧 stdin 原样转发给容器进程；外层 bash -s 的脚本本身就来自 stdin，于是容器进程和脚本解析器在抢同一份流——脚本剩余部分被当成容器进程的输入吃掉，会话静默截断，退出码还是 0。"
  - q: "ssh -n 和 heredoc 为什么不能一起用？"
    a: "-n 把 ssh 的 stdin 重定向到 /dev/null，而 heredoc 的内容走的就是 stdin——内容到不了远端，命令 rc=0 且输出为空，看起来像执行了其实什么都没做。"
---

把部署脚本改成「单 ssh 会话、远端 bash -s 执行」的形态后，脚本以 rc=0 干净结束，远端却什么都没做——远端 bash -s 从 stdin 读脚本，脚本里的第一个 `docker exec -i` 把剩余脚本当输入吃掉了。

## TL;DR

stdin 是单行道，每个从 stdin 读的进程都在抢同一份流。三处归位清单：① `bash -s` 会话内禁 `docker exec -i`——查询类去掉 `-i` 并显式 `< /dev/null`；② 循环内的 ssh 一律 `< /dev/null`（或 `ssh -n`），否则首轮后循环提前结束；③ 带 heredoc 的会话禁 `ssh -n`——heredoc 走的就是 stdin。

## 问题现象

三种形态，共同点是**退出码干净、报错为空**：

1. `ssh host 'bash -s' < script.sh`，脚本内含 `docker exec -i`：会话在第一个 `-i` 处静默截断，rc=0 假成功
2. `docker exec -i` / ssh 出现在 `while read` 循环内：清单 stdin 被吃，首轮之后循环提前结束
3. `ssh -n host 'bash -s' <<'EOS' … EOS`：heredoc 内容到不了远端，rc=0、输出为空

排查弯路：形态 ① 最难查——退出码、stderr 都干净，自动化验收全绿；直到 diff 远端落位文件才发现脚本只执行了半截。形态 ③ 的空输出一度被当成「远端本来就没数据」。

## 根因：一份 stdin，多个读取者

`bash -s` 的脚本来源就是 stdin；`docker exec -i` 的语义是把**当前 stdin**（此时 = 脚本剩余部分）转发给容器进程。两者相遇，容器进程抢到流，解析器无脚本可读，静默收场。

`ssh -n` 则相反：它把 stdin 接到 `/dev/null`，本意是「这条 ssh 不吃输入」，但当输入恰好是 heredoc 时，被断流的正是要传的内容。

## 解决方案

1. `bash -s` 会话内：`docker exec` 查询去掉 `-i`，并显式断开 stdin：

```bash
ssh host 'bash -s' <<'EOS'
docker exec pg psql -c 'select 1' < /dev/null   # 去 -i，stdin 归位
echo "SENTINEL_A"
EOS
```

2. 循环内的 ssh 一律断流，保住清单 stdin：

```bash
while read -r h; do
  ssh "$h" 'uptime' < /dev/null    # 或 ssh -n "$h" 'uptime'
done < hosts.txt
```

3. 带 heredoc 的会话禁用 `ssh -n`，需要免交互时改在远端命令内解决。

4. 会话末尾加哨兵行并在本地断言，把「静默截断」变成显式失败：

```bash
out=$(ssh host 'bash -s' < script.sh)
case "$out" in *SESSION_DONE*) ;; *) echo "会话被截断" >&2; exit 1;; esac
```

<InfoBox variant="warning" title="注意事项">

rc=0 不等于执行成功：远端会话的完成判据应是哨兵行 + 关键产物复核（文件落位、行数、版本号），退出码只做辅助。三个形态可以叠加出现——排查时按「谁在读 stdin」逐个对位，而不是按报错找。

</InfoBox>

「退出码 0 但实际失败」是一个完整的坑族，CLI 侧的孪生案例见 [aliyun CLI exit 0 假成功：错误走 stderr，jq 兜底遮住报错](/blog/aliyun-cli-exit-zero-false-success)。

## 常见问题

### docker exec -i 进入容器时为什么会吞掉外层脚本的剩余内容？

`-i` 的语义是保持 stdin 打开并转发给容器进程；在外层 `bash -s` 会话里，「当前 stdin」就是脚本剩余部分本身。容器进程和脚本解析器抢同一份流，谁先读谁拿走——脚本从此被当数据吃掉，会话 rc=0 收场。

### ssh -n 和 heredoc 为什么不能一起用？

`-n` 把 ssh 的 stdin 指到 `/dev/null`，heredoc 的内容恰恰通过 stdin 传递。结果是远端收到空输入、rc=0、无输出。需要免交互时用远端命令内置应答，或干脆不用 `-n` 而把输入显式重定向。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24年电商行业实战经验，专注将AI能力落地于真实商业场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">合作咨询</a>
</div>
