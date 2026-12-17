# 业务编排索引

| 编排名称 | 业务目标 | 详情 |
| --- | --- | --- |
| demo.reports.ensure | 查找项目并确认报表存在 | [流程文档](flows/demo-ensure-report.md) |

`demo.reports.ensure` 演示分页查询项目，精确匹配项目名，查询报表，已存在则复用，否则创建。它向下一步传递真实返回的 ID，检查重复 cursor、页数上限和同名歧义。创建路径需要 `--allow-write`。写操作结果不明时重新查询确认。

```sh
node scripts/flow.mjs demo.reports.ensure --input '{"projectName":"演示","reportName":"日报"}' --allow-write
```

该命令仅在替换或配置经验证的模拟接口并开启 ready 后可运行。真实站点流程按其实际协议补充输入、分支、失败处理及对照记录。
