# 独立复核与 Judge 校准统计

[路线图 #11](https://github.com/hpoenixf/fundlix-eval/issues/11) 的离线统计工具。使用 Node 22 及以上版本，输入为已经收集的结构化判定。此工具不执行模型、不读取凭据、不作发布决策。示例中的审阅者、判断和材料摘要全部由脚本生成，不能证明真实人员或模型的表现。

```sh
out=$(mktemp -d)
node calibration/example.mjs plan > "$out/plan.json"
node calibration/example.mjs votes > "$out/votes.json"
node calibration/report.mjs "$out/plan.json" "$out/votes.json" > "$out/report.json"
node -e 'const h=require(process.argv[1]).splits.holdout; console.table(h.referenceJudge.matrix); console.log(h.highRisk)' "$out/report.json"
node --test test/calibration.test.mjs
```

## 先冻结，再打开留出集

1. 协调人定义评判的最小单位，例如一句带有会计期间和金额的主张。每项绑定原答摘要、版本化材料清单摘要及唯一编号。相同事实的改写沿用 family，整组划给 development 或 holdout。校验器拒绝跨组复用 family 或重复的原答与材料摘要对。类似内容的识别仍需人工核对。危险错判、合理弃权和同义改写分别抽样。分层结果与总体结果一起看。
2. 只在开发集修订标准。由领域审阅者事先确认高风险错误定义、目标阈值和争议处理规则。封存策略摘要 policySha256、完整模型标识、提示、判据和设置摘要。示例策略为空，不产生通过结论。生产材料与真实姓名不要放入公开仓库。
3. 两名审阅者独立提交初判，互不可见，也看不到模型意见。若不一致，由第三人独立裁定，先保留两份初判。三人的代号按顺序固定在 reviewers。代号不同只是一致性检查，独立性、留出集保密和阈值的冻结时间由协调人另行验证。
4. 同一目标在两个相反顺序的独立上下文中各评一次。预先平衡 firstOrder，AB 表示目标排第一，BA 表示目标排第二。按同一目标还原两次标签后填入 ab 和 ba。原始顺序、材料、理由和审阅记录单独保管。两次不同记 unstable，缺一次记 missingOrder。报告展示计划顺序的分布，不凭计划推断实际展示。
5. 判定保留 supported、contradicted、unsupported 和 indeterminate 四种。空值表示没有判定。votes 中 first、second、arbitration 为两个初判和裁定。仅在初判齐全且相异时允许裁定。缺行仍占计划分母。使用项目的 selectionJson 规范序列化后计算 SHA-256，votes.planSha256 绑定整份计划。改动模型、判据、材料或提示时另建一套文件，保留旧版。按权限保存含逐项判定的输出，只公开获准的汇总。

## 如何读示例

留出集计划 10 项。两名模拟审阅者都给出意见的有 8 项，其中 6 项一致。1 项经裁定后纳入参考答案。最终有 7 项具备参考判断，5 项同时有稳定的模型判断，其中 3 项相同。humanHuman 矩阵的行、列分别为第一和第二初判。referenceJudge 的行是参考判断，列是稳定的模型判断。原始分歧不会被裁定覆盖。

在高风险项中，把参考答案为 contradicted 或 unsupported 的主张视为已确认问题。示例有 4 项，其中 3 项有稳定判断，1 项被误判为 supported，所以 falseClearance 为 1/3。另有 1 项判断为 indeterminate，1 项缺一次判定。将误放、未定和缺少稳定判断全部计入 missedOrUnresolved 得到 3/4。同步查看 unresolved 了解尚无参考答案的高风险项。空分母的比率和区间均为 null。Wilson 95% 区间只描述样本比例，相关改写不满足独立抽样假设。

本目录只汇总已经绑定的票。原答与评语的采集和对账另见 [#47](https://github.com/hpoenixf/fundlix-eval/pull/47)。本工具没有接入该分支，也未把普通人工复核数据冒充独立留出集。
