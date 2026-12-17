# 产物与运行约定

## 目录

初始化输出一个可独立移动、无需依赖原技能路径的站点目录：

```text
site-name/
  SKILL.md
  site.json
  references/
    coverage.md              # 全站覆盖索引
    api.md                   # 原子接口索引与详情
    flows.md                 # 编排索引
    menus/
      index.md               # 菜单树
      project-management/    # 一级菜单
        index.md
        projects.md          # 二级菜单页面及操作
        reports.md
    flows/demo-ensure-report.md
  scripts/
    api.mjs                  # 一个接口
    flow.mjs                 # 一个编排
    auth.mjs                 # 手动刷新共享认证
    endpoints/
      index.mjs
      project-management/
        projects.mjs
        reports.mjs
    flows/{index,demo-ensure-report}.mjs
    lib/{cdp,auth,auth-store,http,cli,errors}.mjs
```

`demo.*` 均为模拟协议示例，初始化时 `site.json` 的 `ready=false` 会阻止任何 CLI 或 client 请求。完成真实接口实现后，可在授权范围内用独立的临时验证配置开启 ready，通过对照验证后再将交付配置置 ready=true。不保留假接口作为已实现功能。引用 runtime 的固定模块由初始化脚本复制，站点不依赖原 Skill 的绝对路径。

### 菜单、操作与接口文档

- `references/menus/index.md` 记录全站真实导航树。父菜单的 `index.md` 记录子菜单、页面路径和状态，叶子菜单页默认各有一份 MD，支持任意深度。操作少的一级菜单可用一份 MD，单页或极小站点可用一份全站页面文档。
- 页面 MD 逐个记录操作名称、触发控件、前置条件、输入、对应原子接口 ID（多个接口按顺序列出）、业务结果、证据及覆盖状态。菜单中文名称保留在文档，路径和 CLI ID 用稳定英文名称。
- `scripts/endpoints/` 默认按业务域下的资源分文件。同资源的列表、详情和写入操作可以同文件，复杂操作可拆文件，单业务域且接口很少时可用一个模块。每个原子接口独立导出具名函数并注册 CLI ID。共用接口选定一个归属模块，其他菜单引用同一 ID，跨菜单通用接口可放 `endpoints/shared/`。
- `references/api.md` 提供全站 ID、归属页面、方法、路径和副作用索引。每项链接到接口参数、认证、响应和验证详情。接口多时将详细契约放对应菜单下独立文档，保留全站索引，按需读取。
- `scripts/flows/` 与 `references/flows/` 分别管理编排实现和每个流程的说明（输入、原子接口顺序、条件分支、循环、结果传递、错误处理和验证），由 `references/flows.md` 索引。

## 认证

运行时读取 `WEBSITE_CDP_URL`，默认 `http://127.0.0.1:9226`。profile 指定其他 `cdpEnv` 时使用该环境变量。接受浏览器 WebSocket 地址或可发现 `/json/version` 的 HTTP 地址。WSL 使用已配置转发地址。日常认证失败时说明阻塞，不启动、重启或操作浏览器；首次探索才执行[浏览器准备](browser-setup.md)。

`site.json.authProfiles` 可配置多个认证源；每个接口显式指定 `auth` 的 profile 名称，公开接口设 `auth:false`。模板 profile 为 browser。每个 profile 的 `allowedOrigins` 明确限定此认证可以发送到哪些 API origin，即使全局配置允许其它来源也不能越过该限制。

- `pageOrigin` 为已有标签的精确 origin；多个匹配标签时用 `targetUrlPrefix` 消除歧义，否则拒绝随便选一个。即使不同角色标签同域也不能猜。
- `cookieNames` 是允许发送的 Cookie 名；读取时包括 HttpOnly，只向匹配 domain/path/secure/有效期的请求发送，排除非选定 Cookie。`cookieUrls` 可列出已发现的 API URL，使一次认证读取覆盖多个接口。分区 Cookie 暂不发送，需要按实际站点单独验证适配。
- `bindings` 从 `localStorage`、`sessionStorage`、`cookie` 或 `env` 的指定键读取；`jsonPath`（数组）用于 JSON 内嵌 Token。`prefix` 例如 `Bearer `。`into` 可以是 header/query/body，`name` 是目标字段名；body 绑定目前为顶层 JSON 字段。
- Cookie 绑定用于 CSRF 等时，`cookieUrl` 指定其来源 URL，默认 pageOrigin；不会把其他站点的同名 Cookie 当作 Token。
- 仅 env 认证且不发 Cookie 时无需连接浏览器，可用于 API Key、完整 Basic/Bearer 认证头或用户已有私密存储注入。

例如，同一站点以登录 Cookie 和 storage 中的 Token 调用 API，另一个接口使用独立 API Key（以下域名、键名均为占位）：

```json
{
  "browser": {
    "pageOrigin": "https://app.example.com",
    "targetUrlPrefix": "https://app.example.com/workspace/",
    "allowedOrigins": ["https://api.example.com"],
    "cdpEnv": "WEBSITE_CDP_URL",
    "cookieNames": ["session"],
    "cookieUrls": ["https://api.example.com/api/projects"],
    "bindings": [
      {"source":"localStorage","key":"login","jsonPath":["auth","token"],"into":"header","name":"Authorization","prefix":"Bearer "},
      {"source":"sessionStorage","key":"csrf","into":"header","name":"X-CSRF"}
    ]
  },
  "key": {
    "allowedOrigins": ["https://api.example.com"],
    "bindings": [{"source":"env","key":"SITE_API_KEY","into":"header","name":"X-API-Key"}]
  }
}
```

上述对象作为 `authProfiles` 的值。全局 `allowedOrigins` 也需列出实际 API 来源。`cookie` 绑定的键可以与 `cookieNames` 不同，例如读取 CSRF Cookie 到 header，而无需将其作为 Cookie 发送。CDP 的 DOMStorage 协议返回整个存储区，模块立即过滤，仅保留指定键。

### 共享认证数据库

所有生成的站点 Skill 默认共用 `~/website-forge.db`（Node.js 22.13+ 内置 `node:sqlite`）。首次需要浏览器认证时自动建表，数据库权限为 `0600`。按站点名、基础地址、认证 profile、页面来源、标签选择配置和 CDP 地址隔离认证记录。不同账号/租户配置独立 profile，账号切换后手动刷新对应 profile。数据库保存指定 storage 键的值、白名单 Cookie 及作用域和采集时间，包含真实秘密，仅置于用户私有目录。环境变量认证仍从环境读取，不进入数据库。

每次调用优先读取 SQLite。缓存缺失、配置变化、Cookie 到期、指定 `cacheTtlSeconds` 到期或新 URL 未覆盖时，通过 CDP 一次性获取所需认证并原子写回数据库。没有配置 TTL 时根据已知 Cookie 有效期和接口认证拒绝判断失效。建议根据真实鉴权有效期填 `cacheTtlSeconds`，它不是固定全局过期时间。`WEBSITE_FORGE_DB` 可覆盖数据库路径（主要用于隔离测试）。

401/403 或接口已证实的业务认证失效码会使当前缓存失效。read 请求重新读取 CDP 或复用另一个进程已更新的认证，最多重试一次。write 请求更新认证供后续调用使用，原请求不重放。二次认证拒绝时清除被拒绝的缓存并报告；CDP 不可用时保留明确的错误。并发刷新使用记录的 revision 防止旧结果覆盖新认证。不隐式刷新页面、写 Cookie/storage、轮询登录或调用 refresh API。

若站点用 HTTP 200 返回业务认证失效码，接口的 `client.request` 规格可设置 `isAuthRejected: result => result?.code === 实际失效码`，仅使用捕获证实的条件。普通业务错误仍由原子接口函数校验。

手动切换账户或需要提前更新认证时，运行站点目录下的 `node scripts/auth.mjs refresh browser`（`browser` 替换为认证 profile 名称），只输出刷新状态。其他脚本自动读取更新后的数据库。

特殊认证通过 `createClient(config, {loadAuth})` 扩展，异步函数签名 `loadAuth(profile, requestUrl)`，返回 `{headers, query, body}`（可选字段）。可封装已有安全存储或已验证的纯 HTTP 刷新/签名协议。适配器不接收通用浏览器控制对象，仍遵守日常浏览器只读约束；刷新凭据不写入文档。内置模块不保证支持 IndexedDB、HttpAuth、设备证明或所有自定义鉴权；先确认实际存储与协议，不能靠任意页面 eval 补洞。

## 单接口

每个函数有业务参数，调用一次 `client.request()`，然后校验业务返回值。接口文件同时记录稳定 ID、真实 effect（read/write）、method/path/auth；动态 path 值用 encodeURIComponent。动态 query/body 来自调用入参。不要让编排传任意 URL、Cookie 或请求头。

```js
export async function getProject(client, {id}) {
  const result = await client.request({
    id: 'projects.get', effect: 'read', auth: 'browser',
    method: 'GET', path: `/api/projects/${encodeURIComponent(id)}`,
  });
  // 按真实响应校验，例如 result.code === 0 后返回 result.data。
  return result;
}
```

在 `endpoints/index.mjs` 的注册表中将 CLI ID 映射到具名函数。每个发现的接口都要有函数，不把只在编排里内联调用的接口漏掉。公共 HTTP 层处理超时、来源限制、JSON/文本/二进制响应以及错误分类；默认 JSON，`responseType` 可指定 `text`、`binary` 或 `empty`。二进制返回 Buffer，站点函数须明确保存到授权路径并返回业务元数据，CLI 不直接打印 Buffer。CLI 错误只含注册命令名、状态码和安全分类，不含原始请求或响应。站点函数也不要把原始响应嵌入异常。

`allowedOrigins` 精确列出允许携带认证的 API 来源；认证服务独立时使用独立 profile 和客户端。请求禁止自动重定向，跨来源不能沿用主站 Token。站点脚本不把返回的认证值作为业务输出；CLI 会遮蔽常见凭据字段，但未知秘密仍需站点明确去除。

## 编排

用原生 JS 模块表达 if/else、循环、参数变换、结果传递和错误处理，不引入字符串 eval 或新的表达式 DSL。每个流程导出具名 async 函数，在 `flows/index.mjs` 注册，并记录到 references/flows.md。流程导入接口函数，复用同一个 client；不自行 fetch、不访问 CDP。

随附 ensureReport 示例实现：分页查项目 → 传项目 ID 查询报表 → if 已存在则复用 else 创建 → 返回业务结果。它检查重复 cursor，限制最大页数，业务写操作必须有上下文授权。可以用 Promise.all 并行独立的读取；存在前置依赖的写按顺序，遇未知写结果先查询。并发上限、速率和重试按真实站点证据配置，不用更换浏览器规避限制。

普通 JS 分支已能满足编排，无需每次任务重写流程。将反复使用的组合沉淀为命名流程；临时业务编排可新增脚本，仍只导入单接口层。

## 命令

从生成的站点根目录运行：

```sh
node scripts/api.mjs --list
node scripts/api.mjs demo.projects.list --input '{"search":"演示","pageSize":20}'
node scripts/flow.mjs --list
node scripts/flow.mjs demo.reports.ensure --input '{"projectName":"演示","reportName":"日报"}' --allow-write
```

以上调用示例使用离线模拟协议，需要先配置并开启验证用 ready。输入为 JSON 对象，也可 `--input-file /private/input.json`；认证秘密走环境/私密存储，不写在命令参数里。`--allow-write` 仅在本次用户请求已授权流程中的写行为时附加，不增加交互确认。写接口未授权时返回 WRITE_NOT_AUTHORIZED；单接口、编排使用同一执行边界。默认超时 30 秒，按站点需要修改 site.json。

`--list` 不访问浏览器或网站。标准输出只返回业务 JSON；失败返回结构化错误并设置非零退出码。CLI 不能代替接口的业务校验。部分 Node 22 运行环境会在 stderr 提示 SQLite 实验性 API 警告，不影响标准输出。

## 验证工具

技能运行库的离线测试：

```sh
node --test tests/*.test.mjs
```

覆盖本地模拟 CDP、HTTP、只读协议限制、认证作用域、真实编排分支、分页及错误恢复，不连接用户浏览器。对真实站点的验收仍按 [探索与验证](exploration.md)执行。用户仓库要求 HTTP/httpyac 时遵从对应规则，不用本技能绕过。
