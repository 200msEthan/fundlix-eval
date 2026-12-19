# 引用核验练习

[任务 #10](https://github.com/hpoenixf/fundlix-eval/issues/10) 使用自编的[虚构披露、主张和判据](../examples/pilot/citation-v1.json)。只需 Node 22 及以上版本。全部命令离线运行。

```sh
out=$(mktemp -d)
node pilot/citations.mjs catalog > "$out/catalog.json"
node pilot/citations.mjs example > "$out/observations.json"
node pilot/citations.mjs blind "$out/observations.json" > "$out/review.json"
node pilot/citations.mjs grade "$out/observations.json" > "$out/report.json"
node --test test/citations.test.mjs
```

示例已找齐 5 个必需来源。逐条复核 9 条主张后，4 条有支持，1 条与原文矛盾，3 条缺少支持，1 条证据冲突而无法判断。松林的同一份季报既能支持“同比增长 12%”，也能反驳“环比增长 12%”。这组正反例只用于检验评分流程，未测量真实检索系统。

## 独立盲审

协调人只把 review.json 交给两名互不沟通的审阅者。该文件包含材料和待核主张，不含标准答案、系统名称或自动判定。公开样例仅适合练习。正式校准要另留未公开的样本，事先约定判据，并记录审阅者是否看过原题。

1. 按 ticket 逐条记录结论、依据、页码和原文范围。先检查版本、发布时间和可用时间，再检查会计期间、币种、范围、同比或环比，以及预测或实际。日期按 UTC 零点解释。start 和 end 为 UTF-8 字节偏移，包含起点，排除终点。
2. 原文足以推出主张选 supported。原文直接否定主张选 contradicted。缺少限定词、只给预测却断言实绩、只引用其他期间等选 unsupported。同期同口径的可靠材料互相冲突且尚无可用更正，选 indeterminate。若主张本身明确指出冲突并因此保留结论，可选 supported。
3. 封存两份独立记录后再比较。分歧交由第三人给出理由，保留初判与裁定。材料缺失、不可用或引用损坏单独登记，不用模型填补人工意见。

## 读数与边界

- 题库的每条来源按文档名、修订号、页码、发布日、可用日、期间、单页文本排列。每条主张按标识、原文、引用集合、预设标签、理由排列。题库文件按字节冻结，任何更改都需要另存版本。catalog 输出可复制的完整来源绑定。
- 每题独立记录 retrieved 和 claims。retrieved 为 null 表示未知，空数组表示确认未取到。主分母包含所有预定的来源需求，另列有观测部分。只有精确匹配必需版本才计命中。viaRetrieval 单列引用是否见于检索记录，不据此推断主张真假。
- 仅对题库中原文与引用集合均吻合的主张回放预设判断。新表述或换引进入 review，未引用记 uncited，过期之后才可用的材料记 unavailable。缺失保留在计划分母。绑定被篡改时拒绝整份输入。报告同时列出预定、观测和已判主张数以及两个支持率分母。
- 这套回放无法自动理解新文本，不把相似度当作语义证据。它与 30 题严格评分并列，互不改分。
