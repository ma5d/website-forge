# 来源与取舍

以下项目用于研究范式；本技能的文本和运行库独立编写，没有复制其实现或引入其服务。

- [Reverse API Engineer](https://github.com/kalil0321/reverse-api-engineer)：真实网络流量 → 可运行客户端、复用捕获证据、检查客户端真实数据。采用其接口提炼思路；不依赖其模型运行器。
- [BrowserAct Skill Forge](https://github.com/browser-act/skills/tree/main/browser-act-skill-forge)：功能拆解 → 探索 → 验证 → Skill 交付。采用其覆盖和产物分层；日常产物是直接 HTTP 客户端，不是打印浏览器 JS 的 Python 包装。
- [Unbrowse](https://github.com/unbrowse-ai/unbrowse)：已学接口优先直接调用，验证结果是否满足目标。采用其复用思路；不引入节点服务、路由市场、支付及浏览器自动回退。
- [Chrome DevTools Protocol](https://chromedevtools.github.io/devtools-protocol/)：认证读取使用 Target、Network.getCookies 和 DOMStorage.getDOMStorageItems；不用 Runtime.evaluate 执行页面代码。

用户需求决定最终边界：探索阶段可以操作授权页面，日常浏览器只读认证、业务调用纯 HTTP、每个接口独立函数、跨接口业务通过 JS 编排、入口文档保持简短。
