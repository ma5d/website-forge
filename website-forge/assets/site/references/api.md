# 原子接口索引

以下仅为 demo 模拟协议。真实接口逐项记录证据编号、请求方法、路径、参数、认证 profile、响应类型、真实副作用、业务成功条件和对照验证结果。

| CLI ID | 所属页面 | Method / path | effect |
| --- | --- | --- | --- |
| [demo.projects.list](#demoprojectslist) | [项目列表](menus/project-management/projects.md) | GET /api/projects | read |
| [demo.reports.list](#demoreportslist) | [报表管理](menus/project-management/reports.md) | GET /api/reports | read |
| [demo.reports.create](#demoreportscreate) | [报表管理](menus/project-management/reports.md) | POST /api/reports | write |

## demo.projects.list

- 脚本 [projects.mjs](../scripts/endpoints/project-management/projects.mjs)，函数 `listProjects`。
- Query `search`（搜索词）、`cursor`（可选翻页游标）、`pageSize`（1–100，默认 20）。
- 认证 `browser`，模拟响应 `{code: 0, data: {items: [{id, name}], nextCursor}}`。验证业务码、项目字段和游标类型。
- 证据为模拟协议，真实接口待验证。

## demo.reports.list

- 脚本 [reports.mjs](../scripts/endpoints/project-management/reports.mjs)，函数 `listReports`。
- Query `projectId`、`name`，认证 `browser`。
- 模拟响应 `{code: 0, data: {items: [{id, name, projectId}]}}`。验证业务码和报表字段。
- 证据为模拟协议，真实接口待验证。

## demo.reports.create

- 脚本 [reports.mjs](../scripts/endpoints/project-management/reports.mjs)，函数 `createReport`。
- JSON body `projectId`、`name`，认证 `browser`，需要写授权。
- 模拟响应 `{code: 0, data: {id, name, projectId}}`。确认业务码、项目 ID 和名称，异常时查询结果。
- 证据为模拟协议，真实接口待验证。
