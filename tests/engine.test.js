'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// engine.js 在 require 时读取环境变量，所以先起一个 mock 服务再 require
const mock = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, service: 'mock-local-api' }));
    return;
  }
  if (req.url === '/chat') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, reply: 'mock reply', model: 'mock-model' }));
    return;
  }
  res.writeHead(404);
  res.end();
});

let engine;

test('bootstrap', async () => {
  await new Promise(resolve => mock.listen(0, '127.0.0.1', resolve));
  const { port } = mock.address();
  process.env.DSH_LOCAL_API = `http://127.0.0.1:${port}`;
  engine = require('../workflows/engine.js');
});

test('log step returns ok with the logged message', async () => {
  const r = await engine.execStep({ type: 'log', message: 'hello' }, {});
  assert.equal(r.ok, true);
  assert.equal(r.logged, 'hello');
});

test('unknown step type fails without throwing', async () => {
  const r = await engine.execStep({ type: 'nope' }, {});
  assert.equal(r.ok, false);
  assert.match(r.error, /未知步骤类型/);
});

test('delay step waits roughly the requested time', async () => {
  const t0 = Date.now();
  const r = await engine.execStep({ type: 'delay', ms: 20 }, {});
  assert.equal(r.ok, true);
  assert.equal(r.delayed, 20);
  assert.ok(Date.now() - t0 >= 15);
});

test('health step hits the local API and parses the response', async () => {
  const r = await engine.execStep({ type: 'health' }, {});
  assert.equal(r.ok, true);
  assert.equal(r.health.ok, true);
});

test('chat step posts to /chat and returns reply + model', async () => {
  const r = await engine.execStep({ type: 'chat', message: 'hi' }, {});
  assert.equal(r.ok, true);
  assert.equal(r.reply, 'mock reply');
  assert.equal(r.model, 'mock-model');
});

test('runWorkflow executes steps, stops on failure unless continueOnError', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-wf-'));
  const wfPath = path.join(tmp, 'wf.json');
  fs.writeFileSync(wfPath, JSON.stringify({
    name: 'test workflow',
    steps: [
      { type: 'log', message: 'a' },
      { type: 'nope' },
      { type: 'log', message: 'b' }
    ]
  }));
  try {
    const res = await engine.runWorkflow(wfPath);
    assert.equal(res.totalSteps, 3);
    assert.equal(res.completedSteps, 1);
    assert.equal(res.failedSteps, 1);
    assert.equal(res.results.length, 2); // stopped after the failing step
    assert.ok(fs.existsSync(path.join(engine.RUNS_DIR, `${res.runId}.json`)));
    fs.unlinkSync(path.join(engine.RUNS_DIR, `${res.runId}.json`));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('continueOnError keeps the workflow going', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-wf-'));
  const wfPath = path.join(tmp, 'wf.json');
  fs.writeFileSync(wfPath, JSON.stringify({
    name: 'continue workflow',
    steps: [
      { type: 'nope', continueOnError: true },
      { type: 'log', message: 'after' }
    ]
  }));
  try {
    const res = await engine.runWorkflow(wfPath);
    assert.equal(res.results.length, 2);
    assert.equal(res.completedSteps, 1);
    assert.equal(res.failedSteps, 1);
    fs.unlinkSync(path.join(engine.RUNS_DIR, `${res.runId}.json`));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

after(() => { mock.close(); });
