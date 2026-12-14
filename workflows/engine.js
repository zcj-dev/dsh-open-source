#!/usr/bin/env node
// ============================================
// DSH 自动化工作流引擎（Node.js，零新增依赖）
// 读取 JSON 工作流定义，顺序执行步骤，结果落盘
// 运行：node workflows/engine.js <workflow-file.json>
// ============================================

const http = require('http');
const fs = require('fs');
const path = require('path');

const RUNS_DIR = path.join(__dirname, 'runs');
const LOCAL_API = process.env.DSH_LOCAL_API || 'http://127.0.0.1:8888';
const STOCKSIM_API = process.env.DSH_STOCKSIM_API || 'http://127.0.0.1:8765';

if (!fs.existsSync(RUNS_DIR)) fs.mkdirSync(RUNS_DIR, { recursive: true });

// ---------- HTTP 工具 ----------

function request(url, method, body, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const opts = {
      hostname: u.hostname,
      port: u.port,
      path: u.pathname + u.search,
      method,
      headers: { 'Content-Type': 'application/json' }
    };
    const data = body ? JSON.stringify(body) : undefined;
    if (data) opts.headers['Content-Length'] = Buffer.byteLength(data);
    const req = http.request(opts, (res) => {
      let chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf-8') }));
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
    if (data) req.write(data);
    req.end();
  });
}

// ---------- 步骤执行器 ----------

async function execStep(step, ctx) {
  const { type } = step;
  const start = Date.now();

  try {
    if (type === 'chat') {
      const res = await request(`${LOCAL_API}/chat`, 'POST', {
        message: step.message || '',
        model: step.model || 'kilo-auto/free',
        max_tokens: step.max_tokens || 512,
        temperature: step.temperature || 0.7,
        system: step.system || '你是一个 helpful assistant。'
      });
      if (res.status >= 400) throw new Error(`chat HTTP ${res.status}: ${res.body}`);
      const data = JSON.parse(res.body);
      return { ok: data.ok, reply: data.reply, model: data.model };

    } else if (type === 'backtest') {
      const res = await request(`${STOCKSIM_API}/api/backtest/run`, 'POST', {
        engine: step.engine || 'basic',
        symbols: step.symbols || ['sh600519'],
        start_date: step.start_date || '2022-01-01',
        end_date: step.end_date || '2026-11-18',
        initial_capital: step.initial_capital || 1000000,
        benchmark: step.benchmark || 'sh000300',
        slippage_bps: step.slippage_bps || 5,
        strategy: step.strategy || { name: 'SMA_CROSS', params: { fast: 5, slow: 20 } }
      });
      if (res.status >= 400) throw new Error(`backtest HTTP ${res.status}: ${res.body}`);
      const data = JSON.parse(res.body);
      return { ok: true, data };

    } else if (type === 'health') {
      const res = await request(`${LOCAL_API}/health`, 'GET');
      if (res.status >= 400) throw new Error(`health HTTP ${res.status}`);
      return { ok: true, health: JSON.parse(res.body) };

    } else if (type === 'delay') {
      const ms = step.ms || 1000;
      await new Promise(r => setTimeout(r, ms));
      return { ok: true, delayed: ms };

    } else if (type === 'log') {
      console.log(`[LOG] ${step.message || ''}`);
      return { ok: true, logged: step.message || '' };

    } else {
      throw new Error(`未知步骤类型: ${type}`);
    }
  } catch (e) {
    return { ok: false, error: e.message, elapsed: Date.now() - start };
  }
}

// ---------- 工作流运行 ----------

async function runWorkflow(wfPath) {
  const wf = JSON.parse(fs.readFileSync(wfPath, 'utf-8'));
  const runId = `${Date.now()}_${(wf.name || 'untitled').replace(/\s+/g, '_')}`;
  const results = [];
  const ctx = {};

  console.log(`=== 工作流开始: ${wf.name || 'untitled'} (runId: ${runId}) ===`);

  for (let i = 0; i < wf.steps.length; i++) {
    const step = wf.steps[i];
    console.log(`[步骤 ${i + 1}/${wf.steps.length}] ${step.type} ${step.name || ''}`);
    const result = await execStep(step, ctx);
    result.stepIndex = i;
    result.stepType = step.type;
    result.stepName = step.name || '';
    results.push(result);

    if (step.output) {
      ctx[step.output] = result;
    }

    if (!result.ok) {
      console.error(`[步骤 ${i + 1}] 失败: ${result.error}`);
      if (step.continueOnError !== true) {
        console.log(`[工作流中断] 步骤 ${i + 1} 失败且未设置 continueOnError`);
        break;
      }
    } else {
      console.log(`[步骤 ${i + 1}] 完成 (${result.elapsed || '?'}ms)`);
    }
  }

  const runResult = {
    runId,
    workflow: wf.name || 'untitled',
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    totalSteps: wf.steps.length,
    completedSteps: results.filter(r => r.ok).length,
    failedSteps: results.filter(r => !r.ok).length,
    results
  };

  const outFile = path.join(RUNS_DIR, `${runId}.json`);
  fs.writeFileSync(outFile, JSON.stringify(runResult, null, 2), 'utf-8');

  console.log(`=== 工作流结束: ${runResult.completedSteps}/${runResult.totalSteps} 步成功 ===`);
  console.log(`结果文件: ${outFile}`);
  return runResult;
}

// ---------- CLI 入口（require 时只导出，不执行） ----------

if (require.main === module) {
  const wfFile = process.argv[2];
  if (!wfFile) {
    console.log('用法: node workflows/engine.js <workflow-file.json>');
    console.log('示例: node workflows/engine.js workflows/example-workflow.json');
    process.exit(1);
  }

  runWorkflow(path.resolve(wfFile)).catch(e => {
    console.error('工作流执行异常:', e);
    process.exit(1);
  });
}

module.exports = { execStep, runWorkflow, request, RUNS_DIR };
