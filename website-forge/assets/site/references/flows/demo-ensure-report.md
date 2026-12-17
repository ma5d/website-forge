# 确保项目报表存在（demo）

输入 `projectName`、`reportName` 和可选 `maxPages`。CLI 名称 `demo.reports.ensure`，脚本 [demo-ensure-report.mjs](../../scripts/flows/demo-ensure-report.mjs)。

1. 循环调用 [demo.projects.list](../api.md#demoprojectslist)，传递 `nextCursor`，精确匹配项目名称。检查重复 cursor、页数上限与同名歧义。
2. 将唯一项目 ID 传给 [demo.reports.list](../api.md#demoreportslist)，查找同名报表。
3. 存在唯一匹配报表则返回 `action: reused`。不存在时调用 [demo.reports.create](../api.md#demoreportscreate)，返回 `action: created`。创建需要用户写授权。
4. 报表重复、项目缺失、读取失败或写结果不明时终止，写入状态通过查询接口确认。

输出 `action` 与报表 ID、名称、项目 ID。模拟测试覆盖创建、复用和分页异常。真实业务证据待炼化。
