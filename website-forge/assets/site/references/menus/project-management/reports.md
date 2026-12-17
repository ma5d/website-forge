# 项目管理 / 报表管理（demo）

页面路径、账号与租户范围待真实捕获。

| 页面操作 | 原子接口 | 证据 | 状态 |
| --- | --- | --- | --- |
| 查询报表 | [demo.reports.list](../../api.md#demoreportslist) | 模拟协议 | blocked |
| 新建报表 | [demo.reports.create](../../api.md#demoreportscreate) | 模拟协议 | blocked |

## 查询报表

输入项目 ID 和报表名称，校验返回项目归属、名称和报表 ID。调用 `listReports`，见 [reports.mjs](../../../scripts/endpoints/project-management/reports.mjs)。

## 新建报表

输入项目 ID 和报表名称，提交产生写入。验证授权范围、业务响应以及查询回来的记录。写结果不明时通过查询确认。调用 `createReport`，见 [reports.mjs](../../../scripts/endpoints/project-management/reports.mjs)。

实际页面控件、请求证据、必要前置读取、参数校验及结果对照待捕获。
