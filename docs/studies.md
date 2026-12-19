# Fundlix 横评进展

[路线图 #14](https://github.com/hpoenixf/fundlix-eval/issues/14) · [冻结的 30 道虚构金融题](../pilot/README.md) · [采集新回答](model-study.md)

## 先看已完成的实测

这里分别比较模型、Agent 实现和协作方式。跨 Agent 的两组采集时间不同。即使同一款模型再次直接答题，也要保留两次独立试验的成绩。

| 实验 | 提交 / 取回 / 严格合格 | 端到端中位耗时 | 读结果时要注意什么 |
|---|---|---|---|
| [#6 单 Agent 换模型](../pilot/results/MODELS.md) | Luna 30 / 30 / 15，Terra 30 / 30 / 27，Astra 30 / 30 / 28 | 2.112、2.746、2.708 秒 | Terra 和 Astra 只有稀释每股收益一题判定不同。Luna 有 11 题只在推导字段失分。 |
| [#5 不同 Agent 使用 Luna](../pilot/results/AGENTS-COMPARISON.md) | Fundlix 30 / 30 / 15，OpenCode 30 / 30 / 19 | 2.112、1.238 秒 | 历史同题对照，OpenCode 有一题缺少返回型号记录和耗时。 |
| [#5 固定 Terra 换工作流](../pilot/results/ARCHITECTURE.md) | 单 Agent 30 / 28 / 24，双 Agent 30 / 28 / 25 | 2.763、8.646 秒 | 单 Agent 直接作答。双 Agent 由研究员先整理材料，再交给作答 Agent。只按最终回答计分。各缺两份，排名仍可能反转。 |

这批题上建议先用 Terra 直接作答。严格合格要求结果、推导和引用编号都通过。各组分母均为计划的 30 题，弃权率另以取回的原答为分母。实付费用未知。保留[早期工作流试验](../pilot/results/README.md)和[中止批次](../pilot/results/astra-stopped.json)供追溯，后者只有 8 对可比较。

## 离线查看逐题差异

在源码仓库根目录用 Node.js 22 或更新版本执行。以下命令只读取公开数据，无需 Key。用浏览器打开打印出的 HTML 路径，选择试验和分歧筛选项。JSON 另列缺失影响和配对检验。

```sh
out=$(mktemp -d)
node analysis/view.mjs > "$out/comparison.html"
node analysis/paired.mjs models > "$out/models.json"
node analysis/paired.mjs terra > "$out/terra.json"
printf '%s\n' "$out/comparison.html"
```

## 哪些结论还需要验证

- **[#11 语义评判](../pilot/results/ADVISORY.md)**　Terra 独立复核了 Luna 的 30 份原答，认为 29 份有依据，其中也包含结果字段未匹配的回答。尚无真人复核结果。先用[盲审表单和校准示例](../calibration/README.md)了解流程。示例票为合成数据。单次模型判断不改变严格分。
- **[#10 引用](../pilot/CITATIONS.md)**　合成样例把检索命中与逐条主张是否得到支持分开统计。尚不能据此推断真实检索质量。
- **[#7 记忆](../memory/README.md)**　Fundlix 本地模拟传输已核对 10 组虚构场景进入工具输入的记录版本。真实模型如何使用记忆仍待测。
- **[#12 配对统计](../analysis/README.md)**　可重算差值和缺失边界。公开摘要只能核对已公布的数字，无法独立认证原始请求。[#13 证据保管](../custody/README.md)已有合成验签示例，实测记录仍待独立验证。
