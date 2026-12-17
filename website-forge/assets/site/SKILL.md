---
name: __SITE_NAME__
description: __SITE_NAME__ 站点接口与业务流程（初始化模板，待真实探索后替换此描述）。
---

# __SITE_NAME__

当前为待炼化模板。`site.json` 中 ready=false，示例接口仅演示实现方式。

- [能力覆盖](references/coverage.md)
- [一级、二级菜单及页面操作](references/menus/index.md)
- [原子接口索引](references/api.md)
- [业务流程](references/flows.md)

```sh
node scripts/api.mjs --list
node scripts/flow.mjs --list
```

日常业务通过这些 CLI 或导入具名接口函数执行。认证优先读取 `~/website-forge.db`，失效时通过 CDP 只读更新对应 profile。可使用 `node scripts/auth.mjs refresh browser` 手动更新认证。禁止页面操作或页面内网络请求。若有缺口，按 website-forge 的探索阶段补齐。真实接口验证通过后更新配置与文档。写操作须有用户授权，CLI 使用 `--allow-write`。
