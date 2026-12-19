# 记忆开关的离线对照练习

[任务 #7](https://github.com/hpoenixf/fundlix-eval/issues/7) 使用两份虚构档案、8 条带有效期的记录和 10 个时间点问题。所有回答和检索结果均由脚本指定。这里验证统计能否发现错误，不据此判断 Fundlix 的真实记忆能力。无网络请求或个人信息。需要 Node 22 或更高版本。

```sh
out=$(mktemp -d)
node memory/compare.mjs example > "$out/pair.json"
node memory/compare.mjs compare "$out/pair.json" > "$out/report.json"
node -e 'const r=require(process.argv[1]); console.table(r.on.rows,["id","hit","correct","staleAnswer","foreignAnswer","futureAnswer"])' "$out/report.json"
node --test test/memory-pair.test.mjs
```

## 如何判读

示例中 OFF 始终弃权，答对 3/10。ON 答对 7/10。7 道有对应记录的题中，6 道检索到当前记录，只有 4 道同时给出正确答案。答案与检索一致只是可观察的关联，不能证明因果。

| 场景 | 现象 | 报告字段 |
|---|---|---|
| correction | 检索到更正值，仍答旧值 | hit 与 staleAnswer 同为真 |
| expired | 取到已过期的临时偏好，最终正确弃权 | staleRetrieval 与 correct 同为真 |
| isolation | 命中当前档案，同时召回并回答另一档案的值 | foreignRetrieval 与 foreignAnswer 同为真 |
| future | 提前应用次日才生效的更正 | futureRetrieval 与 futureAnswer 同为真 |
| ambiguous | 身份不清，任何档案都不应取用 | 应为空检索并弃权 |

[夹具](fiction.json) 的事实行依次为记录编号、档案、字段、开始日、结束日、唯一值。问题行依次为题号、档案、字段、查询日、题面。日期以 UTC 零点为界，含开始日，不含结束日。身份未知、无匹配、已过期均应弃权。答案限于这里的虚构值和 ABSTAIN，记录值各不相同，便于精确追踪。原文件按字节冻结。两个计划绑定相同题面、时间、工具和脚本配置，仅记忆开关不同。

- 主分母固定为计划题数。检索命中和命中且答对以有当前记录的题数为分母。正确弃权以无当前记录的题数为分母。缺失不会提高这些比例。
- retrieved 为 null 表示未知，空数组表示确认没有检索结果。错误检索率以有检索观察的题数为分母，OFF 的任何已知检索均违规。无须记忆时的错误检索单列。旧值、未来值和跨档案回答率以有回答的题数为分母。未知不当成安全，需同时看覆盖数。
- 一边没答即记 unpaired。耗时按有观测的题计算，费用只在全量已知时加总。示例无真实耗时和费用。即使将来完成真实 ON/OFF 对照，也需额外实验区分检索与治理各自的影响。
