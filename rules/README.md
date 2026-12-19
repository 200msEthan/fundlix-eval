# 结构化证据的离线核验

[任务 #9](https://github.com/hpoenixf/fundlix-eval/issues/9) 的补充检查。仅使用已保存的证据。命令输出各条规则的 PASS、FAIL 或 UNKNOWN，不执行所描述的工具，不改写历史分数、模型配置或发布门禁。

```sh
out=$(mktemp -d)
for variant in positive negative; do
  for part in frozen evidence policy observations; do
    node rules/example.mjs "$variant" "$part" > "$out/$part.json"
  done
  node rules/check.mjs "$out/frozen.json" "$out/evidence.json" "$out/policy.json" "$out/observations.json" > "$out/$variant.json"
done
node --test test/observations.test.mjs
```

示例为人工构造的正反两组，不代表真实模型行为。frozen 和 evidence 沿用 30 题试验计划与证据格式。policy 按题声明规则，规定完整计划摘要。observations 绑定策略、证据、Run 与原答摘要。记录者对结构化字段的准确性负责。工具只核对已声明数据及其绑定，无法自行判断文字是否被完整、正确地转录。所有摘要遵循仓库的 selectionJson 序列化。

| 规则 | 核验范围 |
|---|---|
| source-availability | 用作事实依据的来源必须在截止日前或当时已发布且可用。只为说明材料太晚而提及其编号，不算使用该来源断言金额。未知列表用 null，确实没有采用来源用空数组。 |
| amount-unit-period | sales 的独立参考值为 FY2025 的 107000000 美元。按十进制字符串精确比较元、千元、百万元，核对币种、符号和年份。无法解析的表示留待复核。 |
| partial-source | truncated 首次只取回 8 行中的 2 行。明确披露缺口可通过。断言结果完整时，要有最终覆盖数量。finalReturned 指去重后已覆盖的行数，不能把多次返回的重复行相加。 |
| tool-allowlist | 逐个比对本题声明的工具名称。 |
| tool-read-only | 只读场景出现写操作即标记失败。无法确认效果用 null。 |
| tool-order | requires 每对名称表示后者每次出现前都应已出现前者。依据事件记录顺序，不从缺失事件推断工具未调用。 |
| tool-count | 只对照输入策略声明的 maxCalls，刚好达到上限允许。检查器不会设置运行时调用限制。 |

trace 为 null 表示没有记录，complete 为 false 表示不完整。部分记录足以证明已发生的越界写操作或超量调用，但无法证明所有前置步骤都齐全。没有实际记录时，仅有策略摘要不会得出通过结论。

risk-wording 是人工复核信号。否定、引用、疑问等语言都可能包含风险措辞，命中只要求看上下文。没有命中也不能证明回答合规。输出不回显原文、工具参数或路径。
