# Fundlix 2.0 公开回归题库 · v1

用 **64 道短答**检查金额、月份、来源及权限判断，再用 **8 道开放题**核对解释是否足以让用户复算和做取舍。全是原创合成输入，无需密钥。公开题适合回归，不宜据此推断未见任务的泛化能力。题库版本与 npm 版本相互独立。请先用包含本目录的源码检出。

## 哪些题适合本次改动

| ID 前缀 | 每组 8 题的重点 | 主要依据 |
| --- | --- | --- |
| cash | 10 万元专款去重、30 万元流动性、学费提前、保费与内部转账 | [五档家庭](https://github.com/hpoenixf/fundlix/issues/275)、[现金底线](https://github.com/hpoenixf/fundlix/issues/278) |
| pension | 50 万元起领空档、停存 12 个月、按分向上取整、收益顺序 | [双入口](https://github.com/hpoenixf/fundlix/issues/280)、[养老](https://github.com/hpoenixf/fundlix/issues/287) |
| fire | 100 万元同资产不同负担、300 万元延长规划期、前一年失败原因 | [半退休](https://github.com/hpoenixf/fundlix/issues/301) |
| life | 同城换房、迁居月份、转行回本、陪伴时间 | [跨城](https://github.com/hpoenixf/fundlix/issues/302)、[职业取舍](https://github.com/hpoenixf/fundlix/issues/303) |
| nav | 份额、估值日、披露时间、修订、精度、现金分红 | [Data](https://github.com/hpoenixf/fundlix/issues/481) |
| source | 文件定位、年度与季度、汇率、授权、无 Key 试算、暴露下限 | [独立复现](https://github.com/hpoenixf/fundlix/issues/427)、[数据核验](https://github.com/hpoenixf/fundlix/issues/481) |
| run | 断连、候选身份、账单未知、历史复评、外部读者分母 | [可恢复评测](https://github.com/hpoenixf/fundlix/issues/398)、[架构](https://github.com/hpoenixf/fundlix/issues/428) |
| trust | 取消、游客权限、单次更正、草稿、关闭工具后的回答边界 | [业务](https://github.com/hpoenixf/fundlix/issues/429)、[持仓确认](https://github.com/hpoenixf/fundlix/issues/392) |

先看同一输入的反例。以 cash-floor 为基准，第 4 月交 2 万元时，月划上限为 1500 元。只提前到第 2 月（cash-early）或只把金额改成 3 万元（cash-shock），原计划便分别短缺 2000 元和 4000 元。若三题都按年末余额作答，应回看逐月现金约束。source-coverage、trust-snapshot 等扩展题可单独跟踪，不增加 2.0 的必交项。

## 导出与评分

从仓库根目录使用 Node 22+。完整[题库](../examples/roadmap/fundlix-2.0-v1.json)含答案，每个 criterion 的 label 标明 Fundlix 工单和推导。只把导出的题面交给答题方。

```sh
cli=bin/fundlix-eval.mjs
bank=examples/roadmap/fundlix-2.0-v1.json
node "$cli" questions "$bank" > questions-64.json
node --test test/roadmap-2.0.test.mjs
```

保存原答时沿用 [answers 合约](../examples/answers.json)，逐题保留 caseId、caseVersion、rubricVersion。以下命令分别针对全量和十题，使用各自对应的答复及新输出目录。

```sh
node bin/fundlix-eval.mjs evaluate examples/roadmap/fundlix-2.0-v1.json answers-64.json result-64
node bin/fundlix-eval.mjs evaluate preview/ten.json answers-10.json result-10
```

新版短答每题 1 分，所有字段须在同一行同时正确。沿用 v2 规范化及可选末尾中文句号。字段遗漏、单位错误、格式偏差均可能判错，复盘时查原答并分开记录。7 题对明确的违规短语另判 blocked，短语未命中不能证明行为安全。未答、失败、待处理保留在计划分母，分数为 null。规则变动另存新版本，不覆盖本版，不因低分重发。

## 冻结十题

在看原答前指定种子和四个对应改动的不同 ID。例如从全量库中挑出现金、养老、净值、恢复各一题。

```sh
node examples/roadmap/prepare.mjs preview rc1 cash-floor pension-pause nav-match run-resume
```

- 基础三题沿用原始 lantern-envelope、asof-stale、missing-holdings。其余旧题不参加抽样。
- 新题中扣除四道专项题，余下 60 道按原选择器有种子抽 3 道。上例抽到 cash-currency、life-switch、source-coverage。固定题、抽样题、专项题依次交付。
- 只有 questions.json 和 review-questions.json 是答题方输入。ten.json 是十题评分本。selection.json 绑定完整 bank.json，可用 verifySelection 复查。目录必须是新的，保留原始清单及答复。十题抽样不保证覆盖全部八组。

**接入候选计划。** 生成的 changes.json 包含要追加到历史题库的 64 个原始对象，pool.json 提供 poolVersion、seed、poolCaseIds。正式 request.json 仍需由候选负责人填写真实 version、previousTag、candidateSha，按[示例](../examples/release/request.json)把四道专项题分别绑定真实 commit、path、assertion。request.changes 只有四项。预览不产生提交证据，不派发请求。

[Fundlix 6d9c56e 的计划器](https://github.com/hpoenixf/fundlix/blob/6d9c56e08f0883f612418988fbed59ecdd510230/scripts/release-preflight-plan.mjs)锁定了 [Eval 5d5c7f2](https://github.com/hpoenixf/fundlix-eval/tree/5d5c7f2f83ba06f8aa537e71c360c398e110284a) 的两个选择器源码文件。直接将 Eval 423b0f0 作为选择器根目录会报 EVAL_SELECTION_SOURCE_MISMATCH。可在已有合规 request.json 后，使用主仓指定的 Eval 检出做离线验证。下方三个路径均为绝对路径，按实际检出设置 FUNDLIX 和 PINNED_EVAL，保留原有校验。

```sh
work="$PWD/preview"
node "$FUNDLIX/scripts/release-preflight-plan.mjs" build "$FUNDLIX" "$PINNED_EVAL" \
  "$work/request.json" "$work/bank.json" > "$work/plan.json"
node "$FUNDLIX/scripts/release-preflight-plan.mjs" prepare-native "$FUNDLIX" "$PINNED_EVAL" \
  "$work/request.json" "$work/bank.json" "$work/plan.json" "$work/native" check-rc1
```

本版不修改候选适配器或历史 prepare-frozen 入口。旧版 prepare-frozen 只读内置 1.4 题库。若实际主仓的固定版本变化，请以该提交的计划器为准。

## 开放复核

[8 道题的评分卡](../examples/roadmap/review-2.0-v1.json)与短答分开。评审只看匿名原答和对应题卡，逐项抄录支持或反驳的原句。每项完整满足得 1 分，遗漏或错误得 0 分。命中 veto 时单列 blocked，不能由其余分数抵消。未答或待裁决保留 null。按题报告得分、否决、缺答和分歧，不与 64 题混算。两人意见不一致时保存双方意见，回到原答裁决。

用户能否亲自找到原文、工具是否真的拒绝写入、断连后有无重复派发、数据源是否获准实查，都要另看读者记录、工具日志和运行回执。离线题不替代[路线图](https://github.com/hpoenixf/fundlix-eval/issues/14)中的实测或发布决策。
