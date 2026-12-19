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

## 给独立审阅者的单份表单

用下面的命令生成含两条虚构回答的单文件页面。可直接在本地浏览器打开，不需要服务器或登录。页面不联系模型，不自动上传或保存进度。

```sh
umask 077
out=$(mktemp -d)
node calibration/form.mjs calibration/fictional-review.json > "$out/review.html"
node --test test/independent-form.test.mjs
printf '%s\n' "$out/review.html"
```

真实任务由协调人准备随机排序、去掉身份的材料。按示例提供 rubric 和 items。每项使用唯一的随机 ticket（24 位小写十六进制），task 包含必要的题面与证据，candidate 是原答，verdict 和 reason 均为空值。不要在题面或正文中放模型名称、评分或旁注。工具校验字段结构，无法识别文本里的暗示。页面本身含完整原答，应放在有权限保护的目录中。

两人分别打开独立副本，逐题选择结论并写依据。未完成时也可以导出。确认文件已下载后再关页，下次在相同页面导入进度。导出文件 fundlix-independent-review@1 含整包摘要、按顺序排列的票号、判定和依据，依据可能含敏感信息。不得提交原始页面或个人批注。匹配摘要只能防止误用其他题包，无法认证审阅者身份。

本表用于单人记录。协调人保留两份初判，核实来源、票号和依据后才进入仲裁。未填写的意见不计作正式判断。不能把两份同一人生成的文件当成独立审阅。

## 核对两份独立导出

两名审阅者分别用同一份表单独立完成判断。请在本机将下载文件分别保存在受保护的目录中，避免同名文件覆盖。以下示例沿用上面的虚构题包和临时目录。换成实际材料时，第一项参数必须是生成两份表单的原始 JSON 题包。

```sh
node calibration/readers.mjs calibration/fictional-review.json \
  "$out/first.json" "$out/second.json" > "$out/agreement.json"
node --test test/reader-agreement.test.mjs
```

输出矩阵的行对应第一人，列对应第二人。判定和非空依据都已填写才算一票。“无法判定”是有效选项。两人都完成的题才进入一致率，计数为零时比率为 null。planned 保留全部题数，unpaired 按题去重。followUp 中的数字从 1 开始，对应表单题序，分别列出两人缺评的题和需要仲裁的分歧题。结果省略票号、原答和评语，仍请把题序清单留在本地。

工具拒绝把同一个文件读两次，但无法从两份文件确认是否来自不同审阅者。协调人需独立确认来源并保留初判。统计不会生成参考答案、填充 Judge 票或把已看过的题列入留出集。
