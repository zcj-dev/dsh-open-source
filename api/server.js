#!/usr/bin/env node
// ============================================
// DSH 本地模型调用 API（Node.js 版）
// 封装本机免费模型网关，提供 OpenAI 兼容接口
// 运行：node api/server.js
// 监听：http://127.0.0.1:8888
// ============================================

const http = require('http');
const fs = require('fs');

// ---------- 配置（优先环境变量，无则使用默认值）----------
const RUNTIME_JSON = process.env.DSH_RUNTIME_JSON || '';
const GATEWAY_URL = process.env.DSH_GATEWAY_URL || 'http://127.0.0.1:8341/v1/chat/completions';
const GATEWAY_MODELS_URL = process.env.DSH_GATEWAY_MODELS_URL || 'http://127.0.0.1:8341/v1/models';
const LISTEN_HOST = process.env.DSH_LISTEN_HOST || '127.0.0.1';
const LISTEN_PORT = parseInt(process.env.DSH_LISTEN_PORT || '8888', 10);
const DEFAULT_MODEL = process.env.DSH_DEFAULT_MODEL || 'kilo-auto/free';
const DEFAULT_MAX_TOKENS = parseInt(process.env.DSH_DEFAULT_MAX_TOKENS || '512', 10);
const DEFAULT_TEMPERATURE = parseFloat(process.env.DSH_DEFAULT_TEMPERATURE || '0.7');

let GATEWAY_KEY = process.env.DSH_GATEWAY_KEY || '';

// 如果设置了 RUNTIME_JSON，优先从文件读取 Key 和端口
let runtimeCache = null;
let runtimeCacheTime = 0;
const RUNTIME_CACHE_TTL = 5000;

function loadRuntime() {
  if (!RUNTIME_JSON) return null;
  const now = Date.now();
  if (runtimeCache && now - runtimeCacheTime < RUNTIME_CACHE_TTL) {
    return runtimeCache;
  }
  try {
    const rt = JSON.parse(fs.readFileSync(RUNTIME_JSON, 'utf-8'));
    runtimeCache = rt;
    runtimeCacheTime = now;
    return rt;
  } catch (e) {
    return runtimeCache || null;
  }
}

function resolveGatewayUrl() {
  const rt = loadRuntime();
  if (rt && rt.port) {
    return `http://127.0.0.1:${rt.port}/v1/chat/completions`;
  }
  return GATEWAY_URL;
}

function resolveGatewayModelsUrl() {
  const rt = loadRuntime();
  if (rt && rt.port) {
    return `http://127.0.0.1:${rt.port}/v1/models`;
  }
  return GATEWAY_MODELS_URL;
}

function resolveGatewayKey() {
  const rt = loadRuntime();
  if (rt && rt.key) {
    return rt.key;
  }
  return GATEWAY_KEY;
}

// ---------- HTTP 工具 ----------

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
        'Authorization': `Bearer ${resolveGatewayKey()}`,
        'Content-Length': Buffer.byteLength(data)
      }
    };
    const req = http.request(options, (res) => {
      let chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf-8') }));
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
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${resolveGatewayKey()}`
      }
    };
    const req = http.request(options, (res) => {
      let chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf-8') }));
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
    req.end();
  });
}

async function callGateway(model, messages, maxTokens, temperature) {
  try {
    const res = await postJson(resolveGatewayUrl(), {
      model,
      messages,
      max_tokens: maxTokens,
      temperature,
      stream: false
    });
    if (res.status >= 400) {
      return `[网关 HTTP ${res.status}] ${res.body.slice(0, 500)}`;
    }
    const result = JSON.parse(res.body);
    if (result.choices && result.choices.length > 0) {
      return result.choices[0].message.content;
    }
    return `[网关返回异常] ${res.body.slice(0, 500)}`;
  } catch (e) {
    return `[调用失败] ${e.message}`;
  }
}

async function listModels() {
  try {
    const res = await getJson(resolveGatewayModelsUrl());
    if (res.status >= 400) {
      return [`[获取失败 HTTP ${res.status}]`];
    }
    const result = JSON.parse(res.body);
    if (result.data && Array.isArray(result.data)) {
      return result.data.map(i => i.id).filter(Boolean);
    }
    return [`[解析失败] ${res.body.slice(0, 200)}`];
  } catch (e) {
    return [`[获取失败] ${e.message}`];
  }
}

// ---------- HTTP 服务器 ----------

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj, null, 2);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  const method = req.method;

  if (method === 'OPTIONS') {
    sendJson(res, 200, { ok: true });
    return;
  }

  let body = '';
  if (method === 'POST') {
    await new Promise((resolve) => {
      req.on('data', chunk => { body += chunk; });
      req.on('end', resolve);
    });
  }

  let payload = {};
  if (body) {
    try { payload = JSON.parse(body); } catch (e) { payload = {}; }
  }

  const now = new Date().toISOString();

  try {
    if (method === 'GET' && url === '/health') {
      sendJson(res, 200, { ok: true, service: 'dsh-local-api', port: LISTEN_PORT, ts: now });
    }
    else if (method === 'GET' && url === '/models') {
      const models = await listModels();
      sendJson(res, 200, { ok: true, models, default: DEFAULT_MODEL, ts: now });
    }
    else if (method === 'GET' && url === '/') {
      sendJson(res, 200, {
        ok: true,
        service: 'DSH 本地模型调用 API',
        endpoints: {
          'GET /health': '健康检查',
          'GET /models': '列出可用模型',
          'POST /chat': '发送对话消息',
          'POST /completions': 'OpenAI 兼容 completions'
        },
        example: {
          method: 'POST',
          url: `http://${LISTEN_HOST}:${LISTEN_PORT}/chat`,
          body: { model: DEFAULT_MODEL, message: '你好' }
        },
        ts: now
      });
    }
    else if (method === 'POST' && url === '/chat') {
      const message = payload.message || '';
      const model = payload.model || DEFAULT_MODEL;
      const maxTokens = parseInt(payload.max_tokens) || DEFAULT_MAX_TOKENS;
      const temperature = parseFloat(payload.temperature) || DEFAULT_TEMPERATURE;
      const system = payload.system || '你是一个 helpful assistant。';

      if (!message) {
        sendJson(res, 400, { ok: false, error: 'message 不能为空', ts: now });
        return;
      }

      const messages = [
        { role: 'system', content: system },
        { role: 'user', content: message }
      ];
      const reply = await callGateway(model, messages, maxTokens, temperature);
      sendJson(res, 200, { ok: true, model, reply, ts: now });
    }
    else if (method === 'POST' && url === '/completions') {
      const prompt = payload.prompt || '';
      const model = payload.model || DEFAULT_MODEL;
      const maxTokens = parseInt(payload.max_tokens) || DEFAULT_MAX_TOKENS;
      const temperature = parseFloat(payload.temperature) || DEFAULT_TEMPERATURE;

      if (!prompt) {
        sendJson(res, 400, { ok: false, error: 'prompt 不能为空', ts: now });
        return;
      }

      const messages = [{ role: 'user', content: prompt }];
      const text = await callGateway(model, messages, maxTokens, temperature);
      sendJson(res, 200, { ok: true, model, text, ts: now });
    }
    else {
      sendJson(res, 404, { ok: false, error: 'not found', ts: now });
    }
  } catch (e) {
    sendJson(res, 500, { ok: false, error: e.message, ts: now });
  }
});

server.listen(LISTEN_PORT, LISTEN_HOST, () => {
  console.log(`DSH 本地模型调用 API 已启动`);
  console.log(`  地址：http://${LISTEN_HOST}:${LISTEN_PORT}`);
  console.log(`  网关：${resolveGatewayUrl()}`);
  console.log(`  默认模型：${DEFAULT_MODEL}`);
  console.log(`  按 Ctrl+C 停止`);
});

process.on('SIGINT', () => {
  console.log('\n已停止');
  server.close();
  process.exit(0);
});
