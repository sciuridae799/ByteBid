# ByteBid — 仓库协作与编码规范（AGENTS.md）

> 本文件面向所有参与本仓库开发的开发者与 AI 编程助手。修改代码前请先阅读并严格遵守以下约定，避免破坏项目结构、双环境隔离或线上稳定性。

## 1. 项目概览

**ByteBid** 是面向直播电商场景的实时竞拍全栈应用，包含买家直播间（`/live`）、商家中控台（`/console`）以及仅在 BOE 线下环境开放的运维观测与压测台（`/ops`）。

---

## 2. 项目结构规范

严格遵守以下 Monorepo 目录职责，**禁止在根目录随意新建杂项目录或跨层混写代码**：

```text
ByteBid/
├── AGENTS.md                  # 仓库 AI 协作与编码规范（本文件）
├── README.md                  # 项目简介与在线地址
├── Makefile                   # 本地开发与构建校验快捷命令
├── idl/                       # Thrift 接口契约（变更业务 API 先改这里）
├── backend/                   # Go 后端（独立 go.mod）
│   ├── cmd/
│   │   ├── server/            # 核心竞拍业务后端（MySQL + Redis）
│   │   ├── ops-server/        # 运维观测聚合后端（无 DB 依赖）
│   │   └── ci-runner/         # 轻量 CI/CD 执行器（仅用 Go 标准库）
│   ├── biz/
│   │   ├── handler/           # 接口层（hz 生成，勿堆核心逻辑）
│   │   ├── model/             # 生成模型（hz 生成，勿手改）
│   │   ├── router/            # 路由注册（hz 生成，勿手改）
│   │   ├── service/           # 领域业务逻辑（竞拍、订单、对账等）
│   │   ├── dal/{mysql,redis}/ # 数据访问层与 Redis Lua 脚本
│   │   ├── ws/                # WebSocket Hub 与实时推送
│   │   ├── worker/            # 异步落库、自动结拍、超时回收
│   │   ├── mw/                # 中间件（CORS、鉴权、Prometheus 指标）
│   │   ├── ops/               # 观测聚合与压测透传
│   │   └── upload/            # 商品图片上传
│   ├── pkg/                   # 通用基础包（config / errno / jwt / obs）
│   └── configs/               # 脱敏配置模板（config.prod.yaml / config.boe.yaml）
├── frontend/                  # React + TypeScript + Vite 前端
│   ├── public/                # 静态资源（默认商品图等）
│   └── src/
│       ├── pages/             # 页面级容器（LiveRoom / Console / Ops）
│       ├── components/        # 按模块拆分组件（common / live / console / ops）
│       ├── api/               # HTTP 接口封装
│       ├── ws/                # WebSocket 客户端
│       ├── stores/            # Zustand 状态管理
│       ├── types/             # TypeScript 类型定义
│       └── utils/             # 格式化与工具函数
├── db/
│   ├── migrations/            # 按序号递增的 SQL 迁移（只追加、不改旧文件）
│   └── seed/                  # 种子数据目录
├── loadtest/
│   └── scripts/               # k6 压测脚本（仅面向 BOE 环境）
├── ops/
│   ├── nginx/                 # Nginx 网关与双环境反代配置
│   ├── systemd/               # 各服务 systemd 单元归档
│   ├── prometheus/            # Prometheus 采集配置归档
│   └── grafana/               # Grafana 大盘 JSON 归档
└── ai/                        # 独立 Python AI / Agent 模块（与 Go 业务解耦）
```

### 2.1 后端边界（`backend/`）
- **3 个服务入口严格解耦，禁止互相掺杂依赖**：
  - `cmd/server/`：核心竞拍业务后端（MySQL + Redis）。
  - `cmd/ops-server/`：运维观测聚合后端（**禁止引入业务数据库依赖**，只聚合监控、日志、配置与压测控制）。
  - `cmd/ci-runner/`：轻量 CI/CD 执行器（**仅用 Go 标准库**，禁止引入业务包）。
- **严守 Hertz（`hz`）目录约定**：
  - `biz/router/`、`biz/model/`、`biz/handler/` 为路由与生成层，**不要把核心业务逻辑写进这些目录**，确保后续执行 `hz update` 不覆盖手写代码。
  - 业务逻辑统一放在 `biz/service/`、`biz/dal/{mysql,redis}/`、`biz/ws/`、`biz/worker/`、`biz/mw/`、`biz/ops/`、`biz/upload/`。
- **配置与基础包**：
  - `pkg/` 只放通用基础设施（`config / errno / jwt / obs`），不反向依赖 `biz/`。
  - `configs/` 只存放脱敏后的配置模板（`config.prod.yaml`、`config.boe.yaml`），**严禁写入任何真实密码、Token 或密钥**。

### 2.2 前端边界（`frontend/src/`）
- 按职责分层存放：`pages/`、`components/{common,live,console,ops}/`、`api/`、`ws/`、`stores/`、`types/`、`utils/`。
- **CN 与 BOE 双环境硬隔离**：
  - CN 生产构建仅包含 `/live`、`/console`；
  - BOE 测试构建通过 `import.meta.env.VITE_APP_ENV === 'boe'` 开放 `/ops`（监控、压测、数据复原等）；
  - **严禁将任何测试/运维入口或写操作接口泄漏到 CN 生产环境**（前后端均需校验）。

### 2.3 数据库、压测与运维配置
- **`db/migrations/`**：只允许按序号追加新 SQL（如 `004_xxx.sql`），**禁止修改已上线的历史迁移脚本**。
- **`loadtest/scripts/`**：压测脚本一律走真实业务接口，禁止在业务后端开设压测后门接口，且默认目标只能指向 BOE。
- **`ops/`**：仅存放脱敏后的部署与监控配置归档。

---

## 3. 代码风格与洁癖规范

- **模块化、不写死**：
  - 复杂功能拆成独立小组件或独立 Go 文件，避免把几百行逻辑硬塞进单一页面文件；
  - 场景列表、档位、阈值等尽量配置化，方便后续扩展与调整。
- **极简干净、零死代码**：
  - 废弃功能与旧文件必须彻底删除，不保留未引用的文件、死配置项或冗余兼容层；
  - 一次性调试/验证脚本只放系统 `/tmp/`，绝不污染仓库目录。
- **Go 编码约定**：
  - 提交前必须通过 `go vet ./...` 与全量编译（`cmd/server`、`cmd/ops-server`、`cmd/ci-runner`）；
  - 明确处理错误，复用 `pkg/errno` 统一错误码；监控指标仅记录已匹配业务路由，避免未匹配路径造成高基数污染。
- **TypeScript / React 编码约定**：
  - 提交前必须通过 `pnpm typecheck`（`tsc --noEmit`）以及 BOE / Prod 两套静态构建验证；
  - 避免滥用 `any`；`/ops` 页面组件需同时兼容浅色与 `.ops-dark` 暗色主题；注意移动端与桌面端响应式布局。
- **先对齐、不过度改动**：
  - 涉及目录调整、接口变更、环境配置或方案选型时，先给出方案说明再动手；只改任务相关代码，不顺手大面积格式化无关文件。

---

## 4. 文案与沟通规范（说人话）

- **界面文案直白好懂**：面向用户和开发者的按钮、标题、提示语一律用直白、简洁的中文表达，**避免堆砌晦涩技术黑话**（例如用「固定流量 / 逐步加压」替代「开环恒定 / 寻拐点」）。
- **保持画面克制**：不堆砌冗余解释文字、无用徽章或重复列；每条提示说清“做了什么、影响什么”即可。
- **注释只写“为什么”**：关键设计取舍、隔离边界或并发逻辑写简短注释，不写复述代码的废话注释。

---

### 常用本地命令
- `make dev`：启动前端本地热更新（默认代理到 BOE 测试环境，访问 `http://localhost:5173`；可用 `VITE_API_TARGET` / `VITE_OPS_TARGET` 覆盖目标后端）。
- `make check`：在本地执行与 CI 一致的后端 `go vet`/编译检查和前端类型/双环境构建检查。

---

## 5. Git 与发布规范

- **分支与保护**：
  - 日常开发一律在个人/特性分支进行，**禁止直接向 `main` 推送、强推或删除 `main`**；
  - 所有变更必须通过 Pull Request 合并进 `main`，且需通过全部 CI 检查（敏感信息扫描、后端检查、前端类型与双构建检查）；
  - 未经项目维护者明确指令，AI **禁止擅自执行 `git push`**，且向 `main` 的 PR 创建与 Merge 由维护者手工完成。
- **Commit Message 风格**：遵循 Conventional Commits，清晰简明：
  - `feat(scope):` 新功能
  - `fix(scope):` Bug 修复
  - `style(scope):` 样式与文案调整
  - `refactor(scope):` 重构
  - `ops(scope):` 部署与监控配置
  - `ci:` 流水线相关
  - `docs:` 文档更新
  - `chore:` 构建/开发工具配置

---

## 6. 安全红线

- **严禁提交任何敏感信息**：包括但不限于真实密码、API Key（`sk-...`）、私钥（`*.pem` / `*.key`）、真实 `.env` 文件、服务器凭据文档或生产库导出文件。
- **禁止破坏既有契约**：未经明确要求，不要修改已对外暴露的接口路径、核心竞拍原子逻辑或 CN 生产隔离配置。
