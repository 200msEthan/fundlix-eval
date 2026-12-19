# 同题配对统计

只读取仓库内已经公开的试验数据，重新按题号和冻结计划核对，不发起推理或产生发布决定。需要 Node 22 及以上版本。

```sh
node --test test/paired-description.test.mjs
out=$(mktemp -d)
for study in models terra phase1 astra-stopped; do
  node analysis/paired.mjs "$study" > "$out/$study.json"
done
node -e 'for(const p of require(process.argv[1]).pairs) console.log(p.left,p.right,p.overall.rightMinusLeft,p.holmOverall)' "$out/models.json"
```

## 读结果

正数表示右侧通过率更高。每组计划 30 题。遇到未评分题，主通过率仍以全部计划为分母，另列只看两边都有评分的差值。下表均为百分点。

| 左侧 → 右侧 | 双方有分 | 左胜 / 右胜 | 计划差 | 完整配对差 | 缺失结果所允许的差值 | 双侧精确 p |
|---|---:|---:|---:|---:|---:|---:|
| Luna → Terra | 30 | 2 / 14 | +40.0 | +40.0 | +40.0 | 0.00418 |
| Luna → Astra | 30 | 2 / 15 | +43.3 | +43.3 | +43.3 | 0.00235 |
| Terra → Astra | 30 | 0 / 1 | +3.3 | +3.3 | +3.3 | 1 |
| Terra 直接 → 双 Agent | 28 | 1 / 2 | +3.3 | +3.6 | −3.3 至 +10.0 | 1 |
| 早期试验直接 → 双 Agent | 25 | 2 / 4 | +6.7 | +8.0 | +6.7 至 +23.3 | 0.6875 |
| Astra 中止批次直接 → 双 Agent | 8 | 0 / 0 | −3.3 | 0.0 | −73.3 至 +70.0 | 无可检验分歧 |

Terra 与 Astra 只有一道题严格判定不同。Terra 单双 Agent 的缺失结果足以改变排序。中止批次只覆盖部分查表题。各行采用不同预先登记的试验条件，不能跨行合并为统一排行榜。费用未知时保持 null。时间分位数采用最近秩法，包含测到耗时的失败尝试。

## 方法和限制

- 设右侧通过数减左侧通过数为 D，左右未评分数分别为 L、R，计划数为 N。主差值为 D/N。把每个未知结果分别按通过或失败取极端情况，差值下界为 (D−L)/N，上界为 (D+R)/N。此区间只描述缺失影响，与抽样置信区间分开。两边有分的子集可能偏向简单题。
- 只看双方有评分且一胜一负的题。以胜负机会相等为零假设，取二项分布较小尾概率的两倍，最大为 1。rightShareExact95 为分歧中右胜比例的 Clopper–Pearson 双侧 95% 区间，不等于总体通过率差的区间。没有分歧时比例、区间和检验均记 null。
- 模型试验的三个总体配对作为同一家族用 Holm 法校正，按表格顺序为 0.00836、0.00705 和 1。各题型仅供探索，未作多重校正。题目为手工设计的小样本，同一模板的题可能相关，独立性假设未验证。结果不支持外推，也不能证明模型等效。
- 本工具只处理已发布的 30 题数据。它检查来源类型、题序、控制项和计划摘要，无法用公开摘要独立验证服务器调用或原答。unverifiedControls 提示存在未记录或不可见的设置。未设定风险阈值、否决规则或样本量要求。

[三模型](../pilot/results/MODELS.md) · [默认设置下的工作流](../pilot/results/ARCHITECTURE.md) · [早期配对](../pilot/results/README.md)

## 离线查看逐题横评

```sh
out=$(mktemp -d)
node analysis/view.mjs > "$out/comparison.html"
node --test test/comparison-view.test.mjs
printf '%s\n' "$out/comparison.html"
```

在浏览器中打开生成的单文件报告。可切换独立试验，筛选题型、分歧、未评分、未通过和弃权。顶部保留整批分母，逐题表显示当前筛选范围。页面只嵌入公开数据的判定、耗时、匿名题号和核验摘要，不读取本地采集目录。原答、人工评语和 Judge 记录都不进入页面。
