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

## 评测已有的 Fundlix 答复

从题库选一道合成题，在 Fundlix CLI 中提问。运行完成后，取已发布的答复，按示例另存成答复 JSON。评分时无需再次启动 Fundlix 或调用模型：

```sh
node src/cli.mjs examples/cases.json my-fundlix-answers.json fundlix-results
```

只使用你有权复制的答复。不要将私人答复或评测结果提交到仓库。

[MIT 许可证](LICENSE)
