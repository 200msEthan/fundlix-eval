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

## 按任务复核公开结果

以下命令在源码根目录执行，读取已发布的结果或使用虚构样例。不会重新调用模型。每一行都可以单独运行。

| 任务 | 如何复核 | 验收时应看到什么 |
|---|---|---|
| [#4 冻结题集](../pilot/README.md) | `node --test test/finance-pilot.test.mjs` | 两次独立生成的题集字节一致，三类各 10 题，另有 3 道校准题。合成示例每侧保留失败、超时和缺失各 1 题。 |
| [#5 工作流](../pilot/results/README.md) | `node --test test/phase-one-results.test.mjs` | 早期试验共 60 次计划。直接回答胜 2 题，双 Agent 胜 4 题，同判 19 题，缺 5 对。identity 正确弃权，margin 推导格式退步。保留直接回答为默认。 |
| [#8 证据回读](../pilot/readback.mjs) | `node --test test/pilot-readback.test.mjs` | 重建每张题票的脱敏记录，拒绝版本、来源或原始证据变化。 |
| [#9 规则](../rules/README.md) | `node --test test/observations.test.mjs` | 分别核验时点、金额、截断和工具行为。缺失观测保留 UNKNOWN。 |
| [#10 引用](../pilot/CITATIONS.md) | `node --test test/citations.test.mjs` | 示例命中全部 5 个来源，9 条主张中只有 4 条得到支持。 |
| [#11 评判校准](../calibration/README.md) | `node --test test/calibration.test.mjs test/reader-agreement.test.mjs` | 模拟留出集有 4 条已确认的高风险问题，3 条有稳定评判，其中 1 条被误放。真人校准仍需独立审阅者和预先封存的样本。 |
| [#12 决策演练](../analysis/README.md) | `node --test test/decision.test.mjs` | 整体多过 10 题但高风险组退步时输出 BLOCK。策略只适用于演练。 |
| [#13 保管设计](../custody/README.md) | `node --test test/custody.test.mjs` | 模拟签发者可核验 1 份记录，另有 5 组拒绝样例。真实供应商执行仍未认证。 |
| [#6 模型对照](model-study.md) | `node --test test/model-pilot.test.mjs test/routes.test.mjs` | 已发布的三款 GPT 共 90 份原答。Claude、GPT、DeepSeek 的同协议跨供应商对照仍缺测，独立计划不复用历史分数。 |
| [#7 记忆开关](../memory/README.md) | `node --test test/memory*.test.mjs` | 本地模拟传输下 OFF 命中 0/7。ON 用字段前缀、整句问题、题面关键词分别命中 7/7、0/7、7/7。模型实际采用情况仍缺测。空采集报告保留 10 对未配齐。 |
