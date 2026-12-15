# DSH Open Source

> A local OpenAI-compatible model API, a JSON workflow engine and a stdio MCP server — in one
> zero-dependency Node package.

[![GitHub release](https://img.shields.io/github/v/release/zcj-dev/dsh-open-source)](https://github.com/zcj-dev/dsh-open-source/releases)
![node](https://img.shields.io/badge/node-18%2B-brightgreen?style=flat-square)
![ci](https://github.com/zcj-dev/dsh-open-source/actions/workflows/ci.yml/badge.svg)
![secret-scan](https://github.com/zcj-dev/dsh-open-source/actions/workflows/secret-scan.yml/badge.svg)
![deps](https://img.shields.io/badge/dependencies-zero-blue?style=flat-square)
![license](https://img.shields.io/badge/license-MIT-green?style=flat-square)

## Why

Running an agent locally usually means three separate things: an endpoint the model answers on,
something that schedules multi-step work, and a tool server the agent can call. This repo is all
three, with no build step and no npm install — `node <file>` and it runs.

## Architecture

```mermaid
flowchart LR
  A[DSH gateway<br/>upstream] --> B[api/server.js<br/>OpenAI-compatible<br/>:8888]
  B --> C[workflows/engine.js<br/>JSON steps:<br/>chat · backtest · health · sleep]
  C --> D[(workflows/runs/<br/>results)]
  B --> E[mcp/mcp-server.js<br/>stdio MCP]
  E --> F[Agent host<br/>Claude · any MCP client]
```

| Module | Path | Role |
| --- | --- | --- |
| Local model API | `api/server.js` | OpenAI-compatible `/chat` and `/completions` over an upstream gateway |
| Workflow engine | `workflows/engine.js` | Executes a JSON step list sequentially, persists every run |
| MCP server | `mcp/mcp-server.js` | stdio MCP exposing `filesystem.*`, `shell.exec`, `dsh.chat`, `dsh.health` |

## Quick start

Requires Node 18+. No `npm install` — the project ships zero dependencies.

```bash
git clone https://github.com/zcj-dev/dsh-open-source.git
cd dsh-open-source
cp .env.example .env        # fill in your upstream gateway address and token
```

```bash
# 1. local model API
node api/server.js
curl http://127.0.0.1:8888/health

# 2. workflow engine
node workflows/engine.js workflows/example-workflow.json

# 3. MCP server (stdio)
node mcp/mcp-server.js
```

### Environment

| Key | Meaning | Required |
| --- | --- | --- |
| `DSH_RUNTIME_JSON` | gateway runtime file (auto-discovers port + key) | recommended |
| `DSH_LISTEN_HOST` / `DSH_LISTEN_PORT` | where the local API binds (default `127.0.0.1:8888`) | optional |
| `DSH_WEB_TOKEN` | auth token for the DSH web UI — **read from logs, never commit** | optional |
| `DSH_DEFAULT_MODEL` | model used when the request omits one | optional |

Full list in `.env.example`. Every value there is a placeholder; real values belong in `.env`,
which is gitignored.

## Layout and design notes

```plain
api/          # thin HTTP adapter — no business logic, so the transport can be swapped
workflows/    # step executor; steps are declarative JSON, not code
mcp/          # protocol adapter; tools are one registry, one dispatch table
tools/        # one-click launchers (bat / js / py) for the web UI
```

Why split this way: the transport (`api`), the orchestration (`workflows`) and the tool surface
(`mcp`) change for different reasons and at different rates. Merging them into one server would mean
touching the HTTP layer every time a workflow step is added.

## Connecting an MCP client

```json
{
  "mcpServers": {
    "dsh": {
      "command": "node",
      "args": ["/absolute/path/to/mcp/mcp-server.js"]
    }
  }
}
```

## Security notes

- `.env.example` contains placeholders only. The real `.env` is gitignored.
- The web token rotates on every DSH restart — read it from the launcher log, do not hardcode it.
- The MCP server exposes `shell.exec`. Bind it to stdio only; never expose it over a network socket.

## Tests

```bash
npm test          # node --test tests/engine.test.js tests/mcp.test.js
```

No network and no credentials needed — `tests/engine.test.js` spins up a local mock gateway, so the
whole suite runs offline. Covers step dispatch (`log` / `delay` / `health` / `chat`), unknown-step
failure, workflow stop-vs-continue semantics, and the MCP protocol surface (`initialize`,
`tools/list`, `tools/call`, argument validation, JSON parse errors).

## License

MIT
