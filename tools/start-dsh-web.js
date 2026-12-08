#!/usr/bin/env node
// ============================================
// DSH Web 一键启动器（Node.js 版，可靠可用）
// 绑定局域网 IP，手机同 Wi-Fi 可直连，不依赖 Tailscale
// 运行：node tools/start-dsh-web.js
// ============================================

const { execSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const DSH_NODE = 'D:\\000\\node.exe';
const DSH_CLI = 'C:\\Users\\chan\\AppData\\Roaming\\npm\\node_modules\\@deepseek-ai\\dsh\\lib\\bin.js';
const BIND_HOST = '192.168.0.111';
const BIND_PORT = 3080;
const TOKEN_LOG = 'C:\\Users\\chan\\dsh-web-token.log';

function run(cmd) {
  try {
    return execSync(cmd, { encoding: 'utf-8', maxBuffer: 10 * 1024 * 1024, shell: true }).trim();
  } catch (e) {
    return '';
  }
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function killPort(port) {
  const out = run(`netstat -ano | findstr ":${port}"`);
  const lines = out.split('\n').filter(l => l.includes('LISTENING'));
  if (lines.length === 0) return;
  const parts = lines[0].trim().split(/\s+/);
  const pid = parts[parts.length - 1];
  try {
    run(`taskkill /PID ${pid} /F`);
    console.log(`[OK] 已释放端口 ${port} (PID ${pid})`);
  } catch (e) {
    console.log(`[WARN] 释放端口失败: ${e.message}`);
  }
}

function startDshWeb() {
  if (fs.existsSync(TOKEN_LOG)) fs.unlinkSync(TOKEN_LOG);

  const args = [DSH_CLI, 'web', '--host', BIND_HOST, '--port', String(BIND_PORT), '--no-open'];
  console.log(`[2/4] 启动 DSH Web 绑定 ${BIND_HOST}:${BIND_PORT} ...`);

  const proc = spawn(DSH_NODE, args, {
    detached: true,
    stdio: ['ignore', fs.openSync(TOKEN_LOG, 'w'), fs.openSync(TOKEN_LOG, 'a')]
  });
  proc.unref();
  console.log(`    进程 PID: ${proc.pid}`);
  return proc.pid;
}

async function waitForToken(logPath, timeoutMs = 30000) {
  console.log('[3/4] 等待 DSH Web 启动并提取 Token ...');
  const start = Date.now();
  let lastMsg = '';
  while (Date.now() - start < timeoutMs) {
    const elapsed = Math.floor((Date.now() - start) / 1000);
    if (elapsed % 2 === 0 && elapsed !== lastMsg) {
      lastMsg = elapsed;
      process.stdout.write(`    等待中... ${elapsed}s\r`);
    }
    if (fs.existsSync(logPath)) {
      try {
        const content = fs.readFileSync(logPath, 'utf-8');
        const match = content.match(/token=([A-Za-z0-9_-]+)/);
        if (match) {
          console.log('');
          return match[1];
        }
      } catch (e) {
        // 文件可能被占用，继续等待
      }
    }
    await sleep(1000);
  }
  console.log('');
  return null;
}

async function main() {
  console.log('='.repeat(48));
  console.log(' DSH Web 一键启动（局域网远程连接）');
  console.log('='.repeat(48));

  // 1. 释放端口
  console.log('\n[1/4] 检查端口 ...');
  killPort(BIND_PORT);
  await sleep(1000);

  // 2. 启动
  startDshWeb();

  // 3. 提取 token
  const token = await waitForToken(TOKEN_LOG);
  if (!token) {
    console.log('  [FAIL] 未能获取 Token，查看日志：', TOKEN_LOG);
    if (fs.existsSync(TOKEN_LOG)) {
      console.log(fs.readFileSync(TOKEN_LOG, 'utf-8').slice(-500));
    }
    process.exit(1);
  }

  console.log('  [OK] Token 获取成功');

  // 4. 输出链接
  console.log('\n[4/4] 访问链接（手机同 Wi-Fi 打开）：');
  console.log('='.repeat(48));
  const localUrl = `http://${BIND_HOST}:${BIND_PORT}/?token=${token}`;
  console.log(`  局域网直连： ${localUrl}`);
  console.log(`  Tailscale 域名： https://longz.tailf3c3c1.ts.net/?token=${token}`);
  console.log('='.repeat(48));
  console.log('  提示：token 每次重启 DSH Web 后会变化，重新运行本脚本即可');
  console.log('='.repeat(48));

  console.log('\nDSH Web 正在后台运行，按任意键退出脚本（DSH Web 将继续运行）。');
  process.stdin.resume();
  process.stdin.on('data', () => process.exit(0));
}

main().catch(e => {
  console.error('错误:', e.message);
  process.exit(1);
});
