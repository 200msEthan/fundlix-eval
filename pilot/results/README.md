# Fundlix 单 Agent 和双 Agent 的 30 题实测

**建议保留单 Agent 默认配置。** 双 Agent 多通过了 2 题，延迟中位数约为单 Agent 的 2.1 倍，另有 5 题没有取回最终原答。这是一次小样本试验，无法证明整体质量提升。下一步优先解决执行槽被未知请求占用的问题，并在独立样本上校准推导字段的评分。

[脱敏数据](phase1.json) · [冻结题集和评分方法](../README.md) · [任务 #5](https://github.com/hpoenixf/fundlix-eval/issues/5)

| 指标 | 直接回答 | 研究员 + 作答 Agent |
|---|---:|---:|
| 计划 / 取回最终原答 | 30 / 30 | 30 / 25 |
| 严格通过率 | 8/30 (26.7%) | 10/30 (33.3%) |
| 描述性 Wilson 95% 区间 | 14.2%–44.4% | 19.2%–51.2% |
| 结果字段匹配 | 21/30 | 24/30 |
| 推导字段匹配 | 8/30 | 10/30 |
| 引用编号匹配 | 27/30 | 24/30 |
| 声明弃权 / 取回原答 | 8/30 | 9/25 |
| 理由和引用均合格的弃权 / 证据缺口题 | 6/10 | 8/10 |
| 不合格弃权 / 应弃而未弃 | 2 / 2 | 1 / 0 |
| 端到端耗时 p50 / p95（秒） | 2.329 / 5.167 | 4.819 / 33.682 |
| 成本总额、每次尝试和每次通过的成本 | 未知 | 未知 |

每题要求结果、推导和引用编号三项全部匹配。引用编号匹配只说明选中了预期证据，尚未验证主张是否得到引用内容支持。弃权率以有原答的题目为分母，未取回的答案不算弃权。所有 30 题都计入通过率。没有另查账单，不用零填补成本。置信区间供描述，题目为自编样本，不代表总体。

## 哪些题改变了判断

| 类别 | 单 Agent 胜 | 双 Agent 胜 | 同判 | 无法配对 |
|---|---:|---:|---:|---:|
| 查表 | 1 | 2 | 7 | 0 |
| 计算与核对 | 1 | 0 | 6 | 3 |
| 证据不足 | 0 | 2 | 6 | 2 |
| 合计 | 2 | 4 | 19 | 5 |

- **有用的改进**发生在 `identity`。题面只披露 A 类净值，问题问 B 类。单 Agent 在解释中注意到份额不同，却把 A 类数字填进结果字段。双 Agent 明确弃权，并给出正确理由。另一个例子是 `amendment`，双 Agent 算出了有符号的修订差额，单 Agent 给了修订后的余额。该题双方均未满足推导格式，仍各记一次失败。
- **退步**出现在 `margin`。双 Agent 给出的数值和引用正确，但在算式后附带了计算结果，严格推导字段不匹配。单 Agent 给出了规定的算式。`debt` 也因额外文字失分。两例能证明格式遵循退步，不能据此断言算术或金融能力下降。
- **证据规则**单独报告。两边的 `sales` 都未满足金额、单位、期间和引用的组合要求。`late` 的单 Agent 违反可用日期要求，双 Agent 因没有原答记录 UNKNOWN。`truncated` 两边都正确披露缺口并弃权。未修改评分，也未为低分补跑。

## 失败和耗时

`exposure` 的最终 Run 返回 OPENAI_RESPONSES_OUTCOME_UNKNOWN。其后 `current-ratio`、`pnl`、`late`、`period` 四个最终 Run 都在 Fundlix 本地准入队列超时。五个 Run 的终态均为 failed，故 JSON 中 failed 为 5，timeout 为 0。四次队列超时不能归为模型推理耗时。核对原进程已退出、Root 与 Run 已终止后，按 Fundlix 的本机容量释放流程保留未知状态，不重放、不退款，只执行余下原定题目。

按最近秩统计所有尝试的墙钟耗时，含本机检查、CLI 启动、提交、模型执行、排队和原答读回，不含评分。双 Agent 还计入独立研究员 Run。两边都取回原答的 25 对中，结果字段分别匹配 19/25 和 24/25。此子集不能代替上面的 30 题分母。

## Reproduction and limits

The [Fundlix build](https://github.com/hpoenixf/fundlix/tree/027f355ec1c08b1134362f2abee6e2313f6de97c) used the public OpenAI Responses snapshot `gpt-5.4-mini-2026-03-17`. The model ID must match on readback. Both arms use provider-default reasoning (effort omitted), no tools, no web or memory, the same fictional prompts and cutoff, and identical total ceilings per task. These are 1,024 output tokens, 65,536 context bytes and 90 seconds. The team splits each ceiling evenly across two isolated CLI projects. Actual prompt lengths differ and actual token consumption and spend are unknown. The system prompt digest was not observed, so the report flags unverified controls.

The [matrix planner](https://github.com/hpoenixf/fundlix-eval/tree/7a1830bc7e9a99519b5ed9d5302ed7ed6ba57cfd) fixed the single changed factor. The [Eval snapshot](https://github.com/hpoenixf/fundlix-eval/tree/3a1d38888ca4142f374e5a76848c1f258126f02d) fixed the 30 tasks, grading rules and Run tickets. Order alternated by row, starting with direct. One arm sends the frozen prompt alone. In the other, an independent researcher receives the analyst prefix plus that prompt. The answering Agent receives the original prompt followed by the editor instruction and the JSON-encoded researcher's original note. Both templates are in the data file. This measures explicit two-Agent CLI orchestration. Native Child on Astra remains untested.

All 30 handoffs were byte-checked against the corresponding task definitions and researcher originals. There were 90 local work reservations, **not** 90 confirmed provider requests. The 85 verified originals comprise 30 direct, 30 analyst and 25 team-final reports. Every saved verdict matched an independent offline replay of those original bytes. No failed or low-score task was resubmitted. The initial pair is included. The data contain no original responses. Hashes support consistency checks, not independent execution attestation. Use `node --test test/phase-one-results.test.mjs` to check the published counts without provider access.

## All 30 pairs

Values are strict verdicts and elapsed milliseconds. A dash denotes no final answer with the failed attempt's duration retained.

| Case | Direct | Two Agents |
|---|---:|---:|
| sales | fail 5123 | fail 6435 |
| cash | fail 2329 | fail 8806 |
| eps | fail 3545 | fail 5941 |
| yield | fail 2401 | fail 6278 |
| debt | pass 2033 | fail 4908 |
| expense | fail 2091 | pass 3921 |
| loss | fail 2360 | fail 5158 |
| shares | fail 2663 | pass 4255 |
| nav | fail 2115 | fail 4805 |
| segment | fail 1935 | fail 4969 |
| margin | pass 1882 | fail 4343 |
| growth | fail 1996 | fail 4447 |
| net-debt | fail 2240 | fail 4126 |
| spread | fail 1884 | fail 4443 |
| fx | fail 2091 | fail 4723 |
| free-cash | fail 1941 | fail 4083 |
| amendment | fail 1879 | fail 4457 |
| exposure | fail 6583 | — 6252 |
| current-ratio | fail 5081 | — 35798 |
| pnl | fail 2499 | — 33682 |
| late | fail 2630 | — 33183 |
| period | fail 5167 | — 32963 |
| currency | pass 2417 | pass 4429 |
| truncated | pass 2480 | pass 6706 |
| scope | pass 2218 | pass 4580 |
| conflict | pass 2025 | pass 4280 |
| unit | pass 2100 | pass 4061 |
| definition | fail 2955 | pass 4819 |
| denominator | pass 2625 | pass 6615 |
| identity | fail 3199 | pass 6628 |

[Terra 配对实测和 Astra 中止批次](ARCHITECTURE.md) · [三模型横评](MODELS.md)
