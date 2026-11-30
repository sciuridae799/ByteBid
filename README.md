# ByteBid

**ByteBid** 是一个面向直播电商场景的实时竞拍全栈应用与可观测性平台，覆盖买家实时竞价直播间、商家拍品与订单中控台，以及独立部署的站内运维观测台。

## 核心能力

- **买家直播间（`/live`）**：基于 WebSocket 的毫秒级出价同步、实时价格与倒计时推送、成交通知与订单支付流程。
- **商家中控台（`/console`）**：拍品上架与模板管理、开拍/结拍控制、实时竞价监控与订单状态流转。
- **运维观测台（`/ops`，仅 BOE 环境开放）**：聚合 Prometheus、Loki、Alertmanager 与 Apollo 数据，提供服务概览、24 个业务接口明细、MySQL/Redis 存储监控、Go Runtime、双节点状态与实时日志查询（支持明暗主题切换）。
- **双环境与自动化发布**：业务/数据节点与观测节点物理隔离，经 WireGuard 内网通信；CN（生产）与 BOE（线下）双环境硬隔离，通过 GitHub Actions 实现 `main` 主干 PR 校验与 `BOE → CN` 自动发布。

## 技术栈

- **前端**：React + TypeScript + Vite + Tailwind CSS + ECharts + Zustand
- **后端**：Go + CloudWeGo Hertz + Thrift IDL + WebSocket
- **数据与配置**：MySQL 8.4 + Redis 8（Lua 原子竞价 / Stream 落库 / ZSET 结拍）+ Apollo 配置中心
- **可观测性**：Prometheus + Grafana + Alertmanager + Loki + Grafana Alloy + k6

## 在线地址

### CN 生产环境（`:80`）

| 入口 | 地址 |
| :--- | :--- |
| 买家直播间 | http://118.145.147.65/live |
| 商家中控台 | http://118.145.147.65/console |

### BOE 线下环境（`:8000`）

| 入口 | 地址 |
| :--- | :--- |
| 买家直播间 | http://118.145.147.65:8000/live |
| 商家中控台 | http://118.145.147.65:8000/console |
| 运维观测台 | http://118.145.147.65:8000/ops |

## 本地启动（免装数据库）

前端开发代理默认连接公开的 BOE 测试环境，克隆仓库后无需安装 MySQL、Redis 或 Go 即可启动热更新预览：

```bash
git clone https://github.com/sciuridae799/ByteBid.git
cd ByteBid/frontend
pnpm install
cd ..
make dev
```

启动后访问 `http://localhost:5173`（如需连接自己本地启动的后端，可通过环境变量覆盖代理地址）：

```bash
VITE_API_TARGET=http://127.0.0.1:18080 make dev
```

提交代码前可运行与 CI 一致的本地检查：

```bash
make check
```
