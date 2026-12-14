#!/usr/bin/env node
// ============================================
// DSH 本地 MCP Server（标准 MCP 协议，stdio 通信）
// 提供文件系统、Shell 执行、DSH 对话等工具能力
// 运行：node mcp/mcp-server.js
// ============================================

const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const http = require('http');
const readline = require('readline');

// ---------- 配置（环境变量优先）----------
const DSH_API_URL = process.env.DSH_API_URL || 'http://127.0.0.1:8888/chat';
const DSH_HEALTH_URL = process.env.DSH_HEALTH_URL || 'http://127.0.0.1:8888/health';

function postJson(url, body, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const parsed = new URL(url);
    const options = {
      hostname: parsed.hostname,
      port: parsed.port,
      path: parsed.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data)
      }
    };
    const req = http.request(options, (res) => {
      let chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({ status: res.statusCode, body: buf.toString('utf-8') });
      });
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
    req.write(data);
    req.end();
  });
}

function getJson(url, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const options = {
      hostname: parsed.hostname,
      port: parsed.port,
      path: parsed.pathname,
      method: 'GET'
    };
    const req = http.request(options, (res) => {
      let chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({ status: res.statusCode, body: buf.toString('utf-8') });
      });
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
    req.end();
  });
}

// ---------- 工具实现 ----------

async function tool_filesystem_read(args) {
  const { file_path, encoding = 'utf-8' } = args;
  if (!file_path) throw new Error('file_path 参数必需');
  try {
    const content = fs.readFileSync(file_path, encoding);
    return { content, mimeType: 'text/plain' };
  } catch (e) {
    throw new Error(`读取失败: ${e.message}`);
  }
}

async function tool_filesystem_write(args) {
  const { file_path, content } = args;
  if (!file_path) throw new Error('file_path 参数必需');
  if (content === undefined) throw new Error('content 参数必需');
  try {
    const dir = path.dirname(file_path);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file_path, content, 'utf-8');
    return { success: true, path: file_path, bytes: Buffer.byteLength(content, 'utf-8') };
  } catch (e) {
    throw new Error(`写入失败: ${e.message}`);
  }
}

async function tool_filesystem_list(args) {
  const { directory_path } = args;
  if (!directory_path) throw new Error('directory_path 参数必需');
  try {
    const entries = fs.readdirSync(directory_path, { withFileTypes: true });
    const list = entries.map(e => ({
      name: e.name,
      type: e.isDirectory() ? 'directory' : 'file',
      path: path.join(directory_path, e.name)
    }));
    return { entries: list, count: list.length };
  } catch (e) {
    throw new Error(`列出目录失败: ${e.message}`);
  }
}

async function tool_shell_exec(args) {
  const { command, cwd, timeout = 30000 } = args;
  if (!command) throw new Error('command 参数必需');
  return new Promise((resolve) => {
    exec(command, { cwd, timeout, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        resolve({ code: err.code, stdout: stdout || '', stderr: stderr || '', error: err.message });
      } else {
        resolve({ code: 0, stdout: stdout || '', stderr: stderr || '' });
      }
    });
  });
}

async function tool_dsh_chat(args) {
  const { message, model = 'kilo-auto/free', max_tokens = 1000, temperature = 0.3, system } = args;
  if (!message) throw new Error('message 参数必需');
  const messages = [];
  if (system) messages.push({ role: 'system', content: system });
  messages.push({ role: 'user', content: message });
  const res = await postJson(DSH_API_URL, { model, messages, max_tokens, temperature });
  if (res.status >= 400) throw new Error(`DSH API 错误 ${res.status}: ${res.body.slice(0, 500)}`);
  const result = JSON.parse(res.body);
  if (!result.ok) throw new Error(`DSH API 返回错误: ${result.error || res.body}`);
  return { reply: result.reply, model: result.model, ts: result.ts };
}

async function tool_dsh_health() {
  try {
    const res = await getJson(DSH_HEALTH_URL, 5000);
    if (res.status >= 400) return { ok: false, status: res.status, body: res.body.slice(0, 200) };
    return JSON.parse(res.body);
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// ---------- MCP 协议处理（stdio） ----------

const toolHandlers = {
  'filesystem.read': tool_filesystem_read,
  'filesystem.write': tool_filesystem_write,
  'filesystem.list': tool_filesystem_list,
  'shell.exec': tool_shell_exec,
  'dsh.chat': tool_dsh_chat,
  'dsh.health': tool_dsh_health
};

const toolList = Object.entries(toolHandlers).map(([name]) => ({
  name,
  description: `DSH 本地 MCP 工具：${name}`,
  inputSchema: { type: 'object', properties: {} }
}));

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

function makeResponse(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function makeError(id, code, message, data) {
  return { jsonrpc: '2.0', id, error: { code, message, data } };
}

// 纯函数：给定一条请求消息，返回要发送的响应（或 null 表示无需响应）
function dispatch(msg) {
  const { id, method, params } = msg;

  if (method === 'initialize') {
    return makeResponse(id, {
      capabilities: { tools: {} },
      serverInfo: { name: 'dsh-local-mcp', version: '1.0.0' }
    });
  }

  if (method === 'tools/list') {
    return makeResponse(id, { tools: toolList });
  }

  if (method === 'tools/call') {
    const { name, arguments: args } = params || {};
    const handler = toolHandlers[name];
    if (!handler) {
      return makeError(id, -32601, `未知工具: ${name}`);
    }
    // 返回 Promise<response>
    return handler(args || {}).then(result =>
      makeResponse(id, { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] })
    ).catch(e => makeError(id, -32603, e.message));
  }

  return makeResponse(id, {});
}

function handleLine(line, write) {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch (e) {
    write(makeError(null, -32700, 'Parse error'));
    return;
  }
  const out = dispatch(msg);
  if (out && typeof out.then === 'function') {
    out.then(write);
  } else if (out) {
    write(out);
  }
}

// ---------- CLI 入口 ----------

if (require.main === module) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: false
  });
  rl.on('line', (line) => handleLine(line, send));
  rl.on('close', () => process.exit(0));
  process.stderr.write('dsh-local-mcp 启动，监听 stdio\n');
}

module.exports = { dispatch, handleLine, toolHandlers, toolList };
