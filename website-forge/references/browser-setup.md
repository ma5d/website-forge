# 首次炼化的浏览器准备

只在首次探索、补充接口或页面改版时执行本页。日常运行使用站点 Skill 的只读认证模块，认证失败时也不自动启动、重启或操作浏览器。已有专用 Skill 的任务遵循其浏览器与认证约束。

## 1. 检查 CDP 9226 和 CLI

默认使用 `http://127.0.0.1:9226`。用户指定的 `WEBSITE_CDP_URL`（包括 WSL 转发地址）优先。开始探索前，从通用 Skill 目录执行：

```bash
node scripts/check-exploration.mjs
```

脚本检查 `/json/version` 返回有效浏览器 CDP WebSocket 地址，并检查本机 `playwright-cli --version`。只输出就绪状态。CDP 已可用时直接复用当前浏览器。

从 WSL 访问 9226 失败时，先在 Windows PowerShell 中确认实际监听，避免把网络隔离误判为 Edge 未开启 CDP：

```powershell
(Invoke-WebRequest http://127.0.0.1:9226/json/version -UseBasicParsing -TimeoutSec 4).StatusCode
```

需要经 SSH 访问时，将以下 `windows-host` 替换为已配置的 SSH 主机名。确认 CDP 正常后可复用已有转发，或在独立终端启动本次任务的回环转发：

```bash
ssh -o BatchMode=yes -o ExitOnForwardFailure=yes -NT -L 127.0.0.1:19226:127.0.0.1:9226 windows-host
```

将转发保留在运行终端。后续命令所在终端执行 `export WEBSITE_CDP_URL=http://127.0.0.1:19226`。结束探索后释放本次新建的转发。日常如需认证可以重新建立或复用已有转发。

## 2. 9226 未开启时启动调试实例

从当前系统的应用安装或快捷方式确认 Chromium 可执行文件，使用为调试准备的独立用户资料目录。已有专用资料目录时可复用。Windows 上如需通过既定的自定义路径引用该专用目录，可以用 `mklink /D` 创建目录符号链接。端口、可执行文件及路径在本机确认后再执行。

在 Windows 桌面交互会话中执行以下流程：

1. `Get-NetTCPConnection -LocalPort 9226 -State Listen` 查看监听。若被其他进程占用，核对进程并报告阻塞；不结束无关进程。
2. 如需链接，检查其目标是专用资料目录。使用 `Get-Item -LiteralPath` 检查已有链接的 `LinkType` 和 `Target`，正确则复用。仅在链接路径不存在时创建，已有普通目录或指向错误的链接保留现场并报告。

```powershell
$source = Join-Path $env:LOCALAPPDATA 'WebsiteForge\BrowserProfile'
$link = Join-Path $env:USERPROFILE 'WebsiteForgeBrowserProfile'
New-Item -ItemType Directory -Path $source -Force | Out-Null
$existing = Get-Item -LiteralPath $link -Force -ErrorAction SilentlyContinue
if (-not $existing) {
    New-Item -ItemType Directory -Path (Split-Path $link -Parent) -Force | Out-Null
    cmd.exe /c mklink /D "$link" "$source"
    if ($LASTEXITCODE -ne 0) { throw 'mklink failed' }
}
$item = Get-Item -LiteralPath $link -Force
if ($item.LinkType -ne 'SymbolicLink' -or $item.Target -ne $source) { throw 'Unexpected Edge profile link' }
```

3. 如果该专用资料目录已有实例，正常关闭该实例并等待退出，避免同时打开同一份资料。若端口已经正常提供 CDP，直接复用。
4. 使用已核对的 Chromium 可执行文件启动，指定 `--remote-debugging-port=9226 --remote-debugging-address=127.0.0.1 --user-data-dir="专用资料目录或其链接路径"`。PowerShell `Start-Process` 的 `-ArgumentList` 使用包含完整引号的字符串。确认监听进程及回环地址，再请求 `/json/version` 验证。必要时按第 1 节建立 WSL 转发。首次使用该资料目录时，在浏览器内完成目标站点登录。

结束后保留调试浏览器及标签页，供日常只读认证复用。

## 3. 安装并连接 Playwright CLI

本机已有 CLI 时直接复用；缺失时安装官方包（不需要另下载 Chromium）：

```bash
npm install -g @playwright/cli
playwright-cli --help
playwright-cli attach --help
```

按本机帮助确认实际语法。当前 CLI 支持以下连接方式。选择任务专用 session 名称，并使用现有浏览器，不创建新的浏览器 profile。

```bash
playwright-cli attach --cdp="${WEBSITE_CDP_URL:-http://127.0.0.1:9226}" --session=forge-example
playwright-cli -s=forge-example tab-list
```

从已有标签中选择实际站点，以 `tab-select` 切换；首次探索需要时允许导航。结束时使用 `playwright-cli -s=forge-example detach`，保留用户浏览器和标签页。

## 4. 减少探索 Token

使用 CLI 的 `snapshot [target]`、`find` 和元素引用操作，优先查看菜单或当前业务区域。使用 `requests` 获取请求列表，再按编号查 `request-headers`、`request-body`、`response-body`；仅需要完整证据时才取 `request`。先查看对应命令的帮助，抓取结果可能含凭据与业务数据，将原件重定向到用户私密目录（`umask 077`），在上下文中只读取已脱敏的必要字段和结构。避免反复读取全页 DOM、完整 HAR 和截图。

在打开目标页面或执行操作前完成 attach，使请求记录覆盖该操作；通过动作前后的 `requests` 差异关联真实请求。必要时授权范围内刷新一次，以捕获初始加载接口。日常阶段不再使用 Playwright CLI。
