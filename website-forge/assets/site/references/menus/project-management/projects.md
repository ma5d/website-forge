# 项目管理 / 项目列表（demo）

页面路径、账号与租户范围待真实捕获。

| 页面操作 | 原子接口 | 证据 | 状态 |
| --- | --- | --- | --- |
| 搜索项目 | [demo.projects.list](../../api.md#demoprojectslist) | 模拟协议 | blocked |
| 翻页 | [demo.projects.list](../../api.md#demoprojectslist) | 模拟协议 | blocked |

## 搜索项目与翻页

页面输入搜索词，使用 `search` 查询。下一页传递上一页响应的 `nextCursor`。对照页面匹配项目的 ID、名称与分页终止条件。真实请求编号、参数变化及验证结果待补充。

原子函数 `listProjects` 位于 [projects.mjs](../../../scripts/endpoints/project-management/projects.mjs)。跨页查找并创建报表属于[编排](../../flows/demo-ensure-report.md)。
