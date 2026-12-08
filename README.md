# DSH Open Source

DSH（DeepSeek Harness）本地模型 API、自动化工作流引擎与 MCP Server 开源项目。

基于 **Node.js**，零新增依赖，直接运行即可。适合本地部署、个人自动化、AI Agent 编排等场景。

## 功能模块

| 模块 | 路径 | 说明 |
|------|------|------|
| **本地模型 API** | `api/server.js` | 封装 DSH 免费模型网关，提供 OpenAI 兼容的 `/chat` 和 `/completions` 接口 |
| **自动化工作流引擎** | `workflows/engine.js` | 读取 JSON 工作流定义，顺序执行步骤（对话、回测、健康检查、延时、日志等），结果落盘 |
| **本地 MCP Server** | `mcp/mcp-server.js` | 标准 MCP 协议（stdio），提供文件系统、Shell 执行、DSH 对话等工具能力 |

## 快速开始

### 1. 前置条件

确保本机已运行以下服务（已在你的环境中验证）：

- **DSH 免费模型网关**：`http://127.0.0.1:8341`（或其他端口，通过 `runtime.json` 自动发现）
- **DSH 本地模型 API**：本项目 `api/server.js`，监听 `127.0.0.1:8888`
- **StockSim 回测服务**（可选，用于 `backtest` 步骤）：`http://127.0.0.1:8765`

### 2. 启动本地模型 API

```bash
# 方式一：直接运行
node api/server.js

# 方式二：通过环境变量自定义
DSH_LISTEN_PORT=8888 DSH_DEFAULT_MODEL=kilo-auto/free node api/server.js
```

启动后访问 `http://127.0.0.1:8888/health` 验证。

### 3. 调用对话接口

```bash
curl -X POST http://127.0.0.1:8888/chat \
  -H "Content-Type: application/json" \
  -d '{"message":"你好，用一句话自我介绍","model":"kilo-auto/free","max_tokens":200}'
```

### 4. 运行工作流

```bash
node workflows/engine.js workflows/example-workflow.json
```

运行结果自动保存到 `workflows/runs/` 目录。

### 5. 启动 MCP Server

```bash
node mcp/mcp-server.js
```

MCP Client 可通过 stdio 连接，调用 `filesystem.read/write/list`、`shell.exec`、`dsh.chat`、`dsh.health` 等工具。

## 环境变量

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `DSH_RUNTIME_JSON` | 空 | DSH 网关运行时文件路径，自动读取端口和 Key |
| `DSH_GATEWAY_URL` | `http://127.0.0.1:8341/v1/chat/completions` | 网关聊天接口 URL |
| `DSH_GATEWAY_MODELS_URL` | `http://127.0.0.1:8341/v1/models` | 网关模型列表 URL |
| `DSH_GATEWAY_KEY` | 空 | 网关 Bearer Key（如未设置 RUNTIME_JSON 则使用此项） |
| `DSH_LISTEN_HOST` | `127.0.0.1` | API 监听地址 |
| `DSH_LISTEN_PORT` | `8888` | API 监听端口 |
| `DSH_DEFAULT_MODEL` | `kilo-auto/free` | 默认模型 |
| `DSH_DEFAULT_MAX_TOKENS` | `512` | 默认最大 Token 数 |
| `DSH_DEFAULT_TEMPERATURE` | `0.7` | 默认温度 |
| `DSH_LOCAL_API` | `http://127.0.0.1:8888` | 工作流引擎调用的本地 API 地址 |
| `DSH_STOCKSIM_API` | `http://127.0.0.1:8765` | 工作流引擎调用的 StockSim 地址 |
| `DSH_API_URL` | `http://127.0.0.1:8888/chat` | MCP Server 调用的 DSH 对话地址 |
| `DSH_HEALTH_URL` | `http://127.0.0.1:8888/health` | MCP Server 调用的 DSH 健康检查地址 |

## 工作流步骤类型

| 类型 | 说明 | 关键参数 |
|------|------|----------|
| `chat` | 调本地模型对话 | `message`, `model`, `max_tokens`, `temperature`, `system`, `output` |
| `backtest` | 股票策略回测 | `engine`, `symbols`, `start_date`, `end_date`, `initial_capital`, `benchmark`, `slippage_bps`, `strategy`, `output` |
| `health` | 检查服务健康 | 无 |
| `delay` | 等待指定毫秒 | `ms` |
| `log` | 打印日志 | `message` |

## 许可证

MIT License。详见 [LICENSE](LICENSE)。

## 贡献

欢迎提交 Issue 和 Pull Request。

---

> ⚠️ **注意**：本项目仅封装本地已有服务，不提供模型推理能力。使用前请确保本机已运行 DSH 免费网关和本地模型 API。密钥请通过环境变量或 `runtime.json` 提供，不要写入代码。
