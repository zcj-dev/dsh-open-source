'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const mcp = require('../mcp/mcp-server.js');

test('initialize returns server info and tool capability', () => {
  const res = mcp.dispatch({ jsonrpc: '2.0', id: 1, method: 'initialize' });
  assert.equal(res.jsonrpc, '2.0');
  assert.equal(res.id, 1);
  assert.equal(res.result.serverInfo.name, 'dsh-local-mcp');
  assert.ok(res.result.capabilities.tools);
});

test('tools/list exposes the six built-in tools', () => {
  const res = mcp.dispatch({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  const names = res.result.tools.map(t => t.name).sort();
  assert.deepEqual(names, [
    'dsh.chat', 'dsh.health',
    'filesystem.list', 'filesystem.read', 'filesystem.write',
    'shell.exec'
  ]);
});

test('unknown tool returns -32601', () => {
  const res = mcp.dispatch({
    jsonrpc: '2.0', id: 3, method: 'tools/call',
    params: { name: 'does.not.exist', arguments: {} }
  });
  assert.equal(res.error.code, -32601);
});

test('filesystem.write then read round-trips through tool dispatch', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-mcp-'));
  const file = path.join(dir, 'sub', 'note.txt');
  try {
    const w = await mcp.dispatch({
      jsonrpc: '2.0', id: 4, method: 'tools/call',
      params: { name: 'filesystem.write', arguments: { file_path: file, content: 'hello dsh' } }
    });
    assert.match(w.result.content[0].text, /"success": true/);

    const r = await mcp.dispatch({
      jsonrpc: '2.0', id: 5, method: 'tools/call',
      params: { name: 'filesystem.read', arguments: { file_path: file } }
    });
    assert.match(r.result.content[0].text, /hello dsh/);

    const l = await mcp.dispatch({
      jsonrpc: '2.0', id: 6, method: 'tools/call',
      params: { name: 'filesystem.list', arguments: { directory_path: path.dirname(file) } }
    });
    assert.match(l.result.content[0].text, /note\.txt/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('tool argument validation surfaces as -32603 errors', async () => {
  const r = await mcp.dispatch({
    jsonrpc: '2.0', id: 7, method: 'tools/call',
    params: { name: 'filesystem.read', arguments: {} }
  });
  assert.equal(r.error.code, -32603);
  assert.match(r.error.message, /file_path 参数必需/);
});

test('shell.exec runs a command and returns stdout', async () => {
  const r = await mcp.dispatch({
    jsonrpc: '2.0', id: 8, method: 'tools/call',
    params: { name: 'shell.exec', arguments: { command: 'echo mcp-ok' } }
  });
  assert.match(r.result.content[0].text, /mcp-ok/);
});

test('handleLine reports parse errors as -32700', () => {
  const out = [];
  mcp.handleLine('{not json', o => out.push(o));
  assert.equal(out.length, 1);
  assert.equal(out[0].error.code, -32700);
});

test('handleLine ignores blank lines', () => {
  const out = [];
  mcp.handleLine('   ', o => out.push(o));
  assert.equal(out.length, 0);
});
