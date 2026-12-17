---
name: website-forge
description: 炼化网站为可复用的站点 Skill、接口文档和直接 HTTP 调用脚本。用户说“炼化网站”“把网站变成 skill”“抓网页请求生成接口脚本”“探索网站内部 API”或需要跨接口 if/else、循环、结果传递和业务编排时使用。首次浏览器探索，日常仅通过现有 CDP 只读获取登录态，业务操作全部走接口；也用于扩展或修复已炼化站点。
compatibility: Node.js 22.13+（内置 SQLite）；首次探索使用 Playwright CLI 和现有 Chromium CDP（默认 9226）；日常使用共享认证数据库与 HTTP。
---

# 网站炼化

把网站操作沉淀为人可读的 Markdown 和可独立执行的接口、编排脚本。先复用已有站点 Skill，缺少哪项能力再探索哪项，避免重复浏览。

## 按阶段读取

| 当前任务 | 读取 |
| --- | --- |
| 首次探索前检查 9226、恢复 Edge、安装与连接 Playwright CLI | [浏览器准备](references/browser-setup.md) |
| 首次炼化、补接口、网页改版、导入已有 HAR | [探索与验证](references/exploration.md) |
| 生成站点目录、认证配置、单接口和跨接口编排 | [产物与运行约定](references/runtime.md) |
| 了解三个参考项目与设计取舍 | [来源](references/sources.md) |

## 两种运行模式

- **探索**：先检查当前浏览器是否开启 CDP 9226。未开启时按[浏览器准备](references/browser-setup.md)使用专用资料目录启动调试实例，Windows 可按需用 `mklink` 配置路径。确认 Playwright CLI 已安装，连接 CDP，按一级菜单 → 二级菜单 → 页面操作逐项探索、捕获并验证接口。未获授权的实际变更只观察表单、已有流量并标注待验证。专用业务 Skill 和仓库规则优先。
- **日常**：先读站点 Skill，调用其 `scripts/api.mjs` 或 `scripts/flow.mjs`。认证优先从 `~/website-forge.db` 读取，缺失或失效才通过 CDP 只读更新 SQLite，供其他脚本共享。禁止导航、刷新、点击、输入、新建/关闭标签、注入 fetch 或其他页面脚本。失败不得自动切回浏览器操作；缺接口时报告缺口，需要重新探索时说明并取得该范围授权。

CDP 的只读认证由随附模块限制在列举目标、附加/分离协议会话、读取 Cookie 与指定来源的 local/sessionStorage。它不暴露页面操作或任意 JS 执行。保持浏览器、标签页及存储原状。

## 遍历与记录

1. **菜单用广度优先（BFS）**。用 `playwright-cli` 的 `snapshot` 和 `find` 先登记当前层级的菜单，再逐层展开子菜单。发现入口就写入 `references/menus/index.md`，登记为 `discovered`。
2. **页面内用受控的深度优先（DFS）**。按「菜单路径、页面状态、操作」去重，沿列表、页签、筛选、详情、弹窗、分页等逐项深入，完成一条路径后回到该页继续。重复的详情链接选代表数据验证，覆盖当前账号可见且获授权的业务操作。
3. **边探索边写 Markdown**。对比操作前后的 `requests`，把触发位置、原子接口和脱敏证据写入页面文档。捕获真实请求记 `captured`，独立 HTTP 调用通过业务对照记 `verified`，卡在权限、授权或技术依赖时记 `blocked` 并写明原因。续做时从覆盖记录里的待办项开始。

## 开始生成

从本技能目录运行（替换实际名称和目标地址）：

```sh
node scripts/init-site.mjs --name example-site --url https://example.com --out /absolute/path/example-site
```

输出是一份独立站点 Skill。把示例接口替换为真实发现并验证的接口；示例存在不代表目标站点支持它。只在功能完成并通过验证后标记 ready。

## 必须交付

1. 简短 `SKILL.md`：触发场景、命令、能力边界及按需文档链接。
2. `references/coverage.md` 与 `references/menus/`：默认一个叶子菜单页一个 MD，叶子可处于任意层级，父菜单做索引。一级菜单下只有少量操作时可合并为一份 MD，单页或极小站点可用一份全站页面文档。逐项记录操作、接口映射、证据与覆盖状态。
3. `references/api.md`：全站原子接口索引，链接到菜单操作和具体接口文档，记录参数、认证、响应及业务成功条件。
4. `scripts/endpoints/`：默认一个业务资源一个 JS，例如同一资源的列表、详情、创建可放在 `project-management/reports.mjs`。复杂的上传、下载或签名接口可单独拆文件，单业务域且接口很少的小站可用一个接口模块。每个原子接口保留独立具名函数和 CLI ID，共用接口由多个菜单引用同一实现。
5. `references/flows/` 与 `scripts/flows/`：额外的业务编排目录，一个流程一个文档和脚本，通过导入原子接口实现 if/else、循环、数据传递；不得重写 HTTP、读取浏览器或用页面操作绕过缺口。
6. 与页面或权威结果对照的验证记录。200、空数组、文件生成或抓到请求均不能单独证明业务成功。

## 执行边界

- 固定用户给定的站点、账号、租户和 CDP 端点。浏览器认证通过用户私有 `~/website-forge.db` 共享，各 profile 独立保存。MD、日志、HAR 示例和提交不含真实凭据。
- 认证可来自 Cookie（含 HttpOnly）、指定 local/sessionStorage 键、环境变量，或经验证的纯 HTTP 认证适配器。无法读取或刷新时明确阻塞，不承诺所有网站都能脱离浏览器。
- 接口按真实副作用标记 read/write，不能按 GET/POST 猜测。写调用使用已有用户授权；CLI 的 `--allow-write` 是执行上下文标记，不代替授权，也不要求重复向用户确认。写请求结果不明先查询，不自动重试。
- 默认只向配置中的精确来源发送请求，不跟随重定向携带认证。运行时错误不输出 Token、请求体或完整认证 URL。
- 单站点业务能力持续补到对应站点 Skill；通用入口不堆积站点接口细节。没有实际站点验证时只交付框架并明确限制。
