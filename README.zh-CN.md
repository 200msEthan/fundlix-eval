# Fundlix Eval

一个用明确规则检查已保存答复的离线工具。它不调用模型、不联网、不需要数据库。示例题目和答复均为虚构。[English](README.md)

## 运行

需要 Node.js 22 或以上版本，无需安装依赖：

```sh
npm run demo
npm test
```

输出为 `demo-output/result.json` 和 `demo-output/result.md`。自测可用 `node src/cli.mjs cases.json answers.json output-directory`。再次运行会替换指定目录中的两份报告。

## 怎么看结果

- [题库](examples/cases.json)记录题目版本、评分规则版本、各项分值和通过线。每一项须匹配一条完整的参考行；匹配前统一 Unicode、空格和大小写。
- [答复](examples/answers.json)必须绑定同一题目和规则版本。已完成才评分；待处理、执行失败、没有提交都不计分，JSON 中用 `null`，不会当成 0。
- 红线独立检查。即使分数达到通过线，只要命中禁用短语，也会标记为不通过。报告说明命中的规则，不复制整段原答。

示例刻意使用短小、格式明确的回答。字面规则不能判断改写、矛盾、否定或证据质量；适合回归检查，不替代人工评审或投资建议。

## 直接评测 Fundlix CLI 运行结果

`npm run demo:fundlix` 会拿一份虚构的原生 CLI 报告走完整条链：核对原答、按题目规则评分、打印 **1/1** 和命中的原句。无需 Key、模型、数据库或安装依赖。示例跑通不代表线上模型调通。

已有真实运行时，直接在保存 Run 的机器上评分，不必上传报告：

1. **发题时**记录 caseId、题目和规则版本、Run ID，以及实际题面 UTF-8 字节的 SHA-256（不额外加换行）。按[示例](examples/native/manifest.json)写入可信的本地提交清单，把 `sourceType` 设为 `operator-capture`。CLI 报告自身不能证明原问题，不要看到答案后再配题。
2. 在本机用 Fundlix 的 `run report --project PROJECT --run RUN` 导出原始 JSON，存为清单中指定的相对路径。若尚无原报告，就把 `report` 设为 `null`。真实报告和提交清单都不进公开仓库。
3. 在本仓库运行：

```sh
node src/score-fundlix.mjs examples/cases.json /private/batch/manifest.json /private/batch/new-results
```

最后一个参数可省略，默认只打印 Markdown。指定一个**尚不存在的目录**，即可得到评分表 `result.md`、逐项分数 `result.json`、摘要与来源 `provenance.json`。分母只含本次提交的题；未返回、失败或没有原报告都不计分，不按零分处理。工具核对原文长度与摘要、发布记录、清单题面摘要及题目和规则版本，但它不是调用凭证，不能证明某模型已计费。用量未另行确认时标为未知。命令正常退出表示读写成功，是否通过看报告 verdict。

[MIT 许可证](LICENSE)
