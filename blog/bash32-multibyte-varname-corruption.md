---
title: "Bash 3.2 脚本 set -u 莫名崩溃？$var 紧跟全角字符吞首字节"
description: "macOS 自带 Bash 3.2 加 set -u 时，双引号里的 $var 紧跟全角字符会把首字节吞进变量名，unbound variable 崩在成功路径——统一改 ${var} 花括号写法并 perl 扫描归零"
date: 2026-12-13
tags: [Bash, macOS, 部署脚本]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "为什么同样的 bash 脚本 macOS 上崩、Linux 上正常？"
    a: "macOS 自带 /bin/bash 停在 3.2（2007 年发布），变量名解析在多字节字符上有老缺陷：双引号里 $var 紧跟全角字符时首字节被吞进变量名，变量恒不存在，set -u 直接 unbound variable；Linux 常见的 bash 5.x 同写法全部正常。"
  - q: "怎么一次排查出脚本里所有这类写法？"
    a: "用 perl 扫描「$变量名后紧跟非 ASCII 字节」的模式（\\$[A-Za-z_]\\w*[^\\x00-\\x7F]），命中行全部改成 ${var} 花括号写法；花括号明确终止变量名，bash 3.2 与 5.x 行为一致，复扫命中为 0 即清零。"
---

在一个部署到腾讯云的 Node.js 服务的仓库里写部署脚本时，`/bin/bash` 3.2 加 `set -u` 的组合让脚本崩在最不可能的位置——打印成功标记的输出行上，报 `unbound variable`，而同一脚本在 Linux 的 bash 5 上一次通过。

## TL;DR

Bash 3.2 的变量名解析有一个多字节字符缺陷：双引号串里 `$var` 后紧跟任意多字节字符（全角标点、汉字）时，3.2 把该字符的**首字节**吞进变量名（`kv` 变成 `kv<0xEF>`），这个变量恒不存在，`set -u` 直接崩。Bash 5.3 同写法全部正常。解法：变量引用一律写 `${var}`，花括号明确终止变量名；存量脚本用 perl 按 `$[A-Za-z_]\w*[^\x00-\x7F]` 模式扫描清零。

## 问题现象

部署脚本在 macOS 上执行，崩点分布在带 ✓ 的成功输出行：

```text
deploy.sh: line 47: kv<EF>: unbound variable
```

三个反直觉的特征：

1. 崩点全在「成功路径」——测试与演练覆盖不到的输出行
2. 同一行代码在 Linux bash 5.3 上正常
3. 报错里的变量名带不可见字节，肉眼对照源码找不到 `kv` 以外的任何变量

## 根因：$var 的变量名边界在多字节字符上失效

Bash 解析双引号内的 `$var` 时按字节读变量名：读到非法字符即终止名字。3.2 的实现在多字节字符上有个老缺陷——它把多字节字符的**首字节**当成了变量名的一部分。

`kv` 后跟全角冒号「：」（UTF-8 编码 `EF BC 9A`）时，3.2 解析出的变量名是 `kv\xEF` 而不是 `kv`：

| Bash 版本 | `"…$kv："` 的解析结果 | 行为 |
|---|---|---|
| 3.2（macOS /bin/bash） | 变量名 `kv<0xEF>` | 变量不存在，`set -u` 崩 |
| 5.3（Linux 常见） | 变量名 `kv`，全角字符留在串内 | 正常输出 |

排查弯路：最初按「行内容含特殊字符」逐行排查，找不到规律——直到注意到崩点全部带全角字符（✓、中文冒号），且全部在成功输出的 echo 行，才转向变量名解析方向。崩在成功路径不是巧合：只有 echo 行大量使用「`$var` 紧跟全角标点」的组合，业务逻辑行反而少。

## 解决方案

1. 全量替换：`$var` 一律写 `${var}`，花括号明确终止变量名，3.2 与 5.x 行为一致：

```bash
echo "✓ 部署完成：${kv}"    # 原: echo "✓ 部署完成：$kv"
```

2. 存量脚本先扫描再改，模式为「`$变量名` 后紧跟非 ASCII 字节」：

```bash
# 列出所有命中行（带行号）
perl -ne 'print "$.: $_" if /\$[A-Za-z_]\w*[^\x00-\x7F]/' deploy.sh

# 自动替换为花括号写法（先备份再执行）
perl -pi -e 's/\$([A-Za-z_]\w*)([^\x00-\x7F])/\$\{$1\}$2/g' deploy.sh
```

3. 复扫归零：替换后再跑一遍扫描命令，命中应为 0 行，然后完整重跑一次部署演练确认。

<InfoBox variant="warning" title="注意事项">

这个缺陷只在**双引号串内**的 `$var` 紧跟多字节字符时触发，单引号与无引号写法不受影响；但不要靠「去掉双引号」规避——参数展开的分词与通配语义会变。另外本机装了新版 bash 也不安全：shebang 写 `/bin/bash` 的脚本用的仍是系统自带的 3.2。

</InfoBox>

如果你还在 bash 3.2 + `set -u` 组合里遇到**空数组**展开崩溃，那是同族但独立的坑，见 [bash 3.2 set -u：空数组崩，本机炸线上不炸的三个炸点](/blog/bash32-setu-empty-array-unbound)。

## 常见问题

### 为什么同样的脚本 macOS 上崩、Linux 上正常？

macOS 自带的 `/bin/bash` 停在 3.2（2007 年发布，Apple 因 GPLv3 授权问题不再升级系统 bash），变量名解析带这个多字节缺陷；Linux 发行版普遍是 bash 5.x，遇到多字节字符时正确终止变量名。脚本换机器行为分叉，shebang 写法相同也救不了。

### 怎么一次排查出脚本里所有这类写法？

用 perl 扫「`$变量名` 后紧跟非 ASCII 字节」的模式：`perl -ne 'print "$.: $_" if /\$[A-Za-z_]\w*[^\x00-\x7F]/' script.sh`，命中行全部改 `${var}`。半角与全角字符在变量名解析里待遇不同：半角 ASCII 字节能正确终止变量名，全角字符的首字节会被 3.2 吞进名字里——这就是同一个变量有的行正常有的行崩的原因。

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">独立开发者，24年电商行业实战经验，专注将AI能力落地于真实商业场景。</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">合作咨询</a>
</div>
