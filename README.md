# Account Hub

![Go 1.26](https://img.shields.io/badge/Go-1.26-00ADD8?logo=go&logoColor=white) ![React 19](https://img.shields.io/badge/React-19-087EA4?logo=react&logoColor=white) ![TypeScript 5.9](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)  ![SQLite](https://img.shields.io/badge/Storage-SQLite-003B57?logo=sqlite)  ![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

## 简介

Account Hub 是一个自托管的 ChatGPT 和即梦账号管理平台。管理员可以从总览查看两类账号的有效率，在账号列表批量检查或刷新凭据，并从任务记录追踪每个账号的处理结果。

前端采用 React 19、TypeScript 5.9、Vite 7 和 Tailwind CSS 4。生产镜像将前端资源嵌入 Go 1.26 服务，使用 SQLite 保存账号、任务与设置，单个容器即可运行。

## 特性

| 功能 | 支持的操作 |
| --- | --- |
| 账号总览 | 按检查结果筛选账号，查看近 24 小时、7 天或 30 天的任务统计 |
| GPT 账号 | 检查和刷新凭据，查看存储用量、图片与聊天记录，批量删除图片 |
| 即梦账号 | 更新 Session，查询和领取积分，浏览历史作品 |
| 批量任务 | 预览导入结果、跳过重复记录，批量检查、刷新、启用、禁用或删除账号 |
| 自动刷新 | 分平台设置刷新周期、批次大小与账号间隔，通过企业微信接收失败通知 |
| 审计与排查 | 查询操作记录，按日志级别或关键词筛选实时日志 |

## 快速开始

所有命令均在仓库根目录执行。首次启动无需创建 `./.env`。部署服务请使用 [Docker Compose](#docker-部署)，调试源码请参阅[本地开发](#本地开发)。

> [!WARNING]
> 后端默认监听所有 IPv4 接口。启动前请限制 `8500` 端口的访问范围。容器与开发服务共用该端口和 `./backend/data/`，请勿同时启动。

### Docker 部署

安装 Docker 和 Compose v2，选择以下一种方式启动。

**使用预构建镜像**

[compose.yaml](./compose.yaml) 指定的镜像为 `ghcr.io/move132/account-hub:latest`。

```sh
docker compose pull
docker compose up -d
docker compose logs -f account-hub
```

**从当前源码构建**

使用 [compose-local.yaml](./compose-local.yaml) 和 [Dockerfile](./Dockerfile) 构建本地镜像。

```sh
docker compose -f ./compose-local.yaml up -d --build
docker compose -f ./compose-local.yaml logs -f account-hub
```

按 `Ctrl+C` 退出日志查看，容器继续运行。打开 <http://localhost:8500> 访问管理后台。

### 本地开发

准备 Go 1.26、Node.js 24 和 pnpm 10.33.0。在 Linux 或 macOS 上运行以下脚本，按 `Ctrl+C` 可同时停止前后端。

```sh
sh ./run.sh
```

Windows PowerShell 用户可打开两个终端，在**终端一**启动 Go 服务。

```powershell
go -C ./backend mod download
go -C ./backend run ./cmd/account-hub
```

在**终端二**安装依赖并启动 Vite。

```powershell
pnpm --dir ./frontend install --frozen-lockfile --ignore-scripts
pnpm --dir ./frontend dev
```

开发页面位于 <http://localhost:8501>。Vite 将 `/api/` 和 `/health` 转发到 `8500`。直接打开后端端口会看到开发提示页。

### 首次登录与验证

1. 打开[就绪检查](http://localhost:8500/health/ready)。HTTP 状态码为 `200` 且 `data.status` 为 `ready` 时即可登录。
2. 在容器日志或后端终端查找 `generated initial admin password`，读取同一行的 `password` 字段。使用用户名 `admin` 登录，在「账户操作 → 修改密码」中立即更换密码。
3. 进入「GPT账号 → 批量导入」，原样粘贴以下三行，**只点击「预览」**。

```csv
示例一,[替换]
示例二,[替换]
缺少凭据,
```

空数据库应显示 **新增 1 条、重复 1 条、格式错误 1 条**。前两行共用同一个占位值，第三行缺少 Access Token。关闭弹窗即可，预览不会写入账号。

> [!NOTE]
> 系统仅在首次创建管理员时输出初始密码。管理员密码以 Argon2id 哈希保存，重启后沿用已有密码。请限制启动日志的访问权限，分享前将密码、Token、Cookie、API Key 和内网地址替换为 `[替换]`。

## 配置

### 启动参数

| 变量 | 读取位置 | 默认行为与用途 |
| --- | --- | --- |
| `TRUSTED_PROXIES` | [Go 后端](./backend/internal/app/config.go) | 默认留空。填入可信代理 IP 或 CIDR，多个值用英文逗号分隔。登录限流仅在直连方可信时读取 `X-Forwarded-For` |
| `GOPROXY` | [开发脚本](./run.sh) 和 Go 工具链 | 保留自定义模块源。使用 Go 默认源时，脚本优先尝试 `goproxy.cn` |
| `TZ` | 两份 Compose 文件 | 容器时区为 `Asia/Shanghai` |

`run.sh` 会以 Shell 脚本方式加载 `./.env`，请只使用可信文件。手动启动 Go 时需在终端设置变量。若要向容器传入 `TRUSTED_PROXIES`，请在 Compose 文件的 `services.account-hub.environment` 中显式声明。

后端监听端口固定为 `8500`。管理员会话有效期为 24 小时，上游请求超时为 30 秒，后台每 5 秒扫描一次任务。

### 自动刷新与通知

在「系统管理 → 系统设置」中分别配置两类账号。以下为[初始设置](./backend/internal/settings/definitions.go)。

| 设置 | GPT 账号 | 即梦账号 |
| --- | --- | --- |
| 自动刷新 | 关闭 | 关闭 |
| 刷新所需凭据 | Session Token | 邮箱和密码 |
| 刷新周期 | 168 小时 | 7 天 |
| 默认批次大小 | 100 个账号 | 100 个账号 |
| 相邻账号的刷新间隔 | 6 秒 | 2 分钟 |

暂停刷新时请关闭相应开关。即梦的刷新周期设为 `0` 天可能导致反复刷新。

- **网络代理**默认关闭，支持 HTTP、HTTPS、SOCKS5 和 SOCKS5H。可先点击「测试代理」检查连接。
- **企业微信通知**默认关闭，支持 Webhook 群机器人和 MCP 机器人。使用 Webhook 时填写机器人地址，使用 MCP 时填写接口地址和会话 ID。点击「发送测试通知」验证配置。

### 导入与导出

支持粘贴文本或上传 `.txt`、`.csv` 文件。单次最多 10,000 条记录，整个请求不超过 8 MiB。以下示例无需表头，正式导入前请在本地填写每个 `[替换]` 对应的值。

| 账号 | 每行字段 | 示例 |
| --- | --- | --- |
| GPT 单列 | Access Token | `[替换]` |
| GPT 多列 | 名称、Access Token、Session Token、描述 | `示例账号,[替换],[替换],开发用` |
| 即梦 | 邮箱、密码、Session ID、描述 | `user@example.com,[替换],[替换],开发用` |

描述可省略，含英文逗号的字段用双引号包裹。GPT 按 Access Token 去重，Session Token 可留空，填写后不能与其他账号共用。即梦按 Session ID 去重，同一邮箱可对应多个 Session。

提交后若断线，在原弹窗中保留输入重试，页面会复用幂等键。若已关闭弹窗或修改输入，先到「任务记录」核对结果。

> [!WARNING]
> 「导出选中」生成的 TXT 包含明文 Access Token。「导出启用 Session」生成的 ZIP 包含明文 Session ID，`session-all.txt` 汇总了全部导出记录。请限制文件访问权限，用完及时清理。

### API 访问

在「系统设置 → API Key 管理 → 新增 Key」创建密钥。完整值仅显示一次，请立即保存。调用时将请求头 `Authorization: Bearer [替换]` 中的占位符换成 Account Hub 签发的密钥。

| 授权方式 | 适用范围 |
| --- | --- |
| API Key | GPT 账号列表、按 ID 或邮箱查询、新增、修改、删除、检查与刷新 |
| 管理员会话 | 包含即梦账号、导入导出、内容管理、任务和设置在内的管理功能。写请求还需提交 `X-CSRF-Token` |

登录后可在「文档 → 接口调用」查看各接口的请求参数与响应示例。新增、检查和刷新支持 `Idempotency-Key`。重试同一操作时保持键和请求内容不变。

### 运行维护

| 现象 | 排查方法 |
| --- | --- |
| 能访问页面，但服务未就绪 | [存活检查](http://localhost:8500/health/live) 仅确认 HTTP 服务可响应。[就绪检查](http://localhost:8500/health/ready) 返回 `503` 时，检查数据库连接和后台任务状态 |
| 批量任务有失败项 | 在「任务记录」查看失败条目，再到账号详情核对操作历史 |
| API 请求返回 `401` | 检查密钥是否已删除。携带无效的 `Authorization` 请求头时，接口不会改用管理员 Cookie |
| 反向代理后实时日志不更新 | 检查代理是否允许 `/api/v1/runtime-logs/stream` 持续传输 SSE 响应。内存最多保留最近 1,000 条日志 |

**升级前**等待导入完成，停止服务并备份整个 `./backend/data/`。预构建镜像使用 `docker compose down`，本地镜像使用 `docker compose -f ./compose-local.yaml down`，开发服务使用 `Ctrl+C`。

**升级后**启动服务，后端会自动执行[数据库迁移](./backend/internal/storage/migrations/)。确认服务就绪，再核对账号数、任务记录与刷新设置。

> [!IMPORTANT]
> **上线前**请验证目标主机能拉取或构建镜像，并确认重启后仍使用 `./backend/data/account-hub.db`。生产环境建议固定已验证的镜像版本，通过 HTTPS 访问。数据库、备份和 `./.env` 均应限制访问，禁止提交到版本库。

## 贡献指南

### 目录结构

```text
.
├── backend/
│   ├── cmd/account-hub/        # Go 服务入口
│   ├── internal/               # 账号、鉴权、任务调度和系统设置
│   └── pkg/                    # 上游客户端、SQLite 和日志工具
├── frontend/
│   ├── src/app/                # 路由与布局
│   ├── src/features/           # 业务页面与 API 调用
│   └── src/components/         # 共享组件
├── compose.yaml                # 预构建镜像
├── compose-local.yaml          # 本地构建镜像
├── Dockerfile                  # 多阶段构建
└── run.sh                      # 本地开发脚本
```

### 测试与构建

在仓库根目录运行后端检查与编译。

```sh
go -C ./backend mod download
go -C ./backend test ./...
go -C ./backend vet ./...
go -C ./backend build ./...
```

安装锁定版本的依赖，检查并构建前端。

```sh
pnpm --dir ./frontend install --frozen-lockfile --ignore-scripts
pnpm --dir ./frontend typecheck
pnpm --dir ./frontend lint
pnpm --dir ./frontend build
```

> [!NOTE]
> 后端目前没有 `*_test.go` 文件，测试命令会显示 `[no test files]`。前端提供类型检查和 UI 规范检查，尚未定义 `test` 脚本。可按[首次登录与验证](#首次登录与验证)检查基本流程。

[GitHub Actions](./.github/workflows/docker-publish.yml) 和 Docker 构建会先将 `./frontend/dist/` 复制到 `./backend/internal/web/dist/`，再编译 Go 服务。要验证嵌入后的页面，请按[Docker 部署](#docker-部署)中的源码方式构建。
