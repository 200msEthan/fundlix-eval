# 用自己的 Agent 做同题横评

固定同一组题目、资料和规则。先在[候选配置](../examples/native/agent-model-matrix.json)中登记每款 Agent 的实现版本和请求型号。改动实现时使用不同的 agent 标识。同一模型、不同 Agent 的组合按 agent 对照，同一 Agent、不同模型的组合按 model 对照。两者同时变化时列入 excluded，不据此判断哪个因素产生了差异。

## 先跑一个离线例子

在源码仓库根目录用 Node 22 以上版本执行。示例回调只返回虚构文本。四个候选中只为两个生成记录，让你看到尚未执行的两组也保留五道题。

```sh
umask 077
out=$(mktemp -d)
book=examples/native/v1.4-cli-cases-v2.json
matrix=examples/native/agent-model-matrix.json
node bin/fundlix-eval.mjs batch freeze "$book" examples/native/frozen-strata.json matrix-demo > "$out/selection.json"
node bin/fundlix-eval.mjs batch matrix "$book" "$out/selection.json" "$matrix" --markdown
node --input-type=module - "$book" "$out/selection.json" "$matrix" "$out" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs'
import { collectCandidate } from './integrations/agent-matrix.mjs'
const [book,selection,matrix]=process.argv.slice(2,5).map(f=>JSON.parse(readFileSync(f)))
const out=process.argv[5]
const adapters={
  'fundlix-small': ({prompt})=>prompt.includes('持仓')?'持仓：未知。':'资料不足',
  'opencode-small': ()=>'资料不足'
}
for(const [id,answer] of Object.entries(adapters)){
  const result=await collectCandidate(book,selection,matrix,id,'synthetic-fixture',answer)
  writeFileSync(out+'/'+id+'.json', JSON.stringify(result), {flag:'wx',mode:0o600})
}
JS
node integrations/agent-matrix.mjs "$book" "$out/selection.json" "$matrix" \
  "$out/fundlix-small.json" "$out/opencode-small.json" > "$out/comparison.json"
node -e 'const r=require(process.argv[1]); console.table(r.candidates.map(x=>({id:x.id,...x.summary}))); console.table(r.pairs)' "$out/comparison.json"
```

## 换成已经授权的真实入口

在调用前确认模型版本、工具权限和上下文，把 adapters 换成自己的答题函数并使用 operator-capture。回调收到 caseId、caseVersion、rubricVersion 和 prompt，只把原题交给 Agent，返回原始文本。调用 collectCandidate 会逐题执行回调，可能产生费用。若已有保存文件，直接运行最后两条命令即可重新统计，不要再次调用回调。每次执行请采用独立目录。原答文件留在本地。

- 回调抛错按失败保留，待处理、失败和缺答都计入计划分母。输出包含各组严格通过率、各题判定和每对的单方通过、双方通过、双方均未通过及未配对数。双方均未通过包含触发禁用规则的回答，逐题仍保留 blocked。
- 每组只允许一份已绑定的答复文件。不同冻结计划、不同数据类别和重复候选会被拒绝。采集摘要将候选编号、计划、数据类别和答复文件绑定在一起。它只验证一致性，无法验证实际执行者、模型或调用费用。时间、用量和授权证明请另存。
- 该入口复用独立版 runEvaluation 和 evaluate，适合普通题库。财务 30 题试验有专门的三字段判据，查看[实测横评](studies.md)时按其原始判据解释。
