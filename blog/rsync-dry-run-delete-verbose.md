---
title: "rsync 删除预演恒通过？dry-run 不加 -v 没有 deleting 行"
description: "rsync --delete --dry-run 非 verbose 模式不输出文件行，grep '^deleting ' 恒空，删除范围校验形同虚设，2>/dev/null 还会吞掉自身错误——预演加 -v、stderr 可见"
date: 2026-12-13
tags: [rsync, Linux, 运维]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "rsync --dry-run 为什么什么都不输出？"
    a: "非 verbose 模式下 dry-run 只做模拟、不打印文件清单，deleting 行同样不出现——删除预演的 grep 恒为空、校验恒通过。必须加 -v 才有逐文件输出。"
  - q: "怎么校验 rsync --delete 的删除范围？"
    a: "rsync -avn --delete（-v 必须加）抓 '^deleting ' 行做白名单断言；grep 无匹配时用 || true 兜住退出码；禁用 2>/dev/null——它会把 rsync 自身的错误也洗成「无删除项」。"
---

部署脚本的「删除范围校验」环节里，`rsync --delete --dry-run` 加 grep 断言跑了很久，预演永远通过——直到一次真实的误删才发现，这道校验从上线第一天起就没拦过任何东西。

## TL;DR

`rsync --dry-run` 在非 verbose 模式下**不输出任何文件行**，`grep '^deleting '` 恒为空 → 删除范围校验恒通过，形同虚设；`2>/dev/null` 还会把 rsync 自身的错误洗成同一个「无删除项」。解法：预演必须加 `-v`，stderr 改 `2>&1` 可见，grep 无匹配用 `|| true` 兜退出码，删除范围按白名单断言。

## 问题现象

```bash
# 原校验逻辑：预演抓 deleting 行比对白名单
rsync -an --delete src/ host:dst/ | command grep '^deleting '
# → 输出恒为空，无论远端会被删多少文件
```

三个叠加因素让坑更隐蔽：

1. 预演「永远通过」，脚本里没有任何失败痕迹
2. `2>/dev/null` 压噪音的同时，把 rsync 的连接错误也吞了——校验失败被伪装成「无删除项」
3. grep 无匹配时退出码非 0，脚本里的 `|| true` 又把这个唯一的信号抹掉了

排查弯路：最初以为 `--dry-run` 会像 plan 类工具一样输出完整计划清单，还怀疑是 grep 模式写错——本地对空目录实测才发现，非 verbose 下 dry-run 一个文件行都不打。

## 根因：dry-run 的输出是 -v 的函数

rsync 的 dry-run 只模拟传输与删除，不落盘；它的**逐文件输出本身属于 verbose 行为**——不加 `-v`，普通模式只打印摘要（甚至什么都不打），`deleting` 行自然不存在。于是「抓 deleting 行」的断言对象恒为空集，校验逻辑永远成立：

```text
预期: dry-run 输出 deleting 行 → grep 比对白名单 → 拦住超范围删除
实际: 非 -v 时输出为空 → grep 空集 → 恒「通过」
```

## 解决方案

```bash
# 1. 预演加 -v：deleting 行才会出现
del_plan=$(rsync -avn --delete src/ host:dst/ 2>&1 | command grep '^deleting ' || true)

# 2. 白名单断言：不在预期清单内的删除行直接失败
while IFS= read -r line; do
  case "$line" in
    */keep-this/*) ;;                    # 白名单内，放行
    *) echo "超范围删除: $line" >&2; exit 1 ;;
  esac
done <<EOF
$del_plan
EOF

# 3. stderr 必须可见：2>&1 而不是 2>/dev/null，连接/权限错误直接显形
```

要点三条：`-v` 是 deleting 行的唯一开关；`2>&1` 替代 `2>/dev/null`，真错误不得伪装成空；`|| true` 只兜 grep 无匹配的退出码，rsync 自身失败要另判（输出含 `rsync error` 或退出码非 0 时中止）。

<InfoBox variant="warning" title="注意事项">

`rsync -a` 还有一个独立的备份坑：`-a` 会重置目标文件的 mtime，导致「拉完的备份马上被清理任务删掉」，见 [rsync -a 拉完的备份就被清理删掉：-a 会重置目标 mtime](/blog/rsync-a-resets-mtime-fresh-backup-deleted)。删除校验和 mtime 这两处独立出错，建议一次排查完。

</InfoBox>

## 常见问题

### rsync --dry-run 为什么什么都不输出？

dry-run 的逐文件清单（含 deleting 行）属于 verbose 输出，非 `-v` 模式只做模拟、不打印任何文件行。判断删除范围必须 `rsync -avn --delete`。

### 怎么校验 rsync --delete 的删除范围？

预演加 `-v` 抓 `^deleting ` 行，逐行过白名单；无匹配用 `|| true` 兜退出码；stderr 走 `2>&1` 保持可见。凡「恒空即恒过」的校验都要反向怀疑一次——拿一个必然命中删除行的样例实测断言真的会 FAIL，才说明校验活着。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24年电商行业实战经验，专注将AI能力落地于真实商业场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">合作咨询</a>
</div>
