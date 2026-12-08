#!/usr/bin/env python3
# ============================================
# DSH Web 一键启动器（Python 版，可靠可用）
# 绑定局域网 IP，手机同 Wi-Fi 可直连，不依赖 Tailscale
# 运行：python tools/start-dsh-web.py
# ============================================

import subprocess
import re
import sys
import time
import os

DSH_NODE = r"D:\000\node.exe"
DSH_CLI = r"C:\Users\chan\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\lib\bin.js"
BIND_HOST = "192.168.0.111"
BIND_PORT = 3080
TOKEN_LOG = r"C:\Users\chan\dsh-web-token.log"

def kill_port(port):
    """杀掉占用指定端口的进程"""
    try:
        result = subprocess.run(
            ["netstat", "-ano"],
            capture_output=True, text=True, shell=True
        )
        for line in result.stdout.splitlines():
            if f":{port}" in line and "LISTENING" in line:
                parts = line.split()
                pid = parts[-1]
                subprocess.run(["taskkill", "/PID", pid, "/F"], capture_output=True)
                print(f"[OK] 已释放端口 {port} (PID {pid})")
                time.sleep(2)
                return True
    except Exception as e:
        print(f"[WARN] 释放端口失败: {e}")
    return False

def start_dsh_web():
    """启动 DSH Web 并捕获输出"""
    if os.path.exists(TOKEN_LOG):
        os.remove(TOKEN_LOG)

    cmd = [DSH_NODE, DSH_CLI, "web", "--host", BIND_HOST, "--port", str(BIND_PORT), "--no-open"]
    print(f"[2/4] 启动 DSH Web 绑定 {BIND_HOST}:{BIND_PORT} ...")

    proc = subprocess.Popen(
        cmd,
        stdout=open(TOKEN_LOG, "w"),
        stderr=subprocess.STDOUT,
        creationflags=subprocess.CREATE_NEW_PROCESS_GROUP
    )
    print(f"    进程 PID: {proc.pid}")
    return proc

def wait_for_token(log_path, timeout=30):
    """等待并提取 token"""
    print("[3/4] 等待 DSH Web 启动并提取 Token ...")
    start = time.time()
    while time.time() - start < timeout:
        time.sleep(2)
        if os.path.exists(log_path):
            with open(log_path, "r", encoding="utf-8", errors="ignore") as f:
                content = f.read()
            match = re.search(r'token=([A-Za-z0-9_-]+)', content)
            if match:
                return match.group(1)
        # 检查进程是否还在运行
    return None

def main():
    print("=" * 48)
    print(" DSH Web 一键启动（局域网远程连接）")
    print("=" * 48)

    # 1. 释放端口
    print("\n[1/4] 检查端口 ...")
    kill_port(BIND_PORT)

    # 2. 启动
    proc = start_dsh_web()

    # 3. 提取 token
    token = wait_for_token(TOKEN_LOG)
    if not token:
        print("  [FAIL] 未能获取 Token，查看日志：", TOKEN_LOG)
        if os.path.exists(TOKEN_LOG):
            with open(TOKEN_LOG, "r", encoding="utf-8", errors="ignore") as f:
                print(f.read()[-500:])
        sys.exit(1)

    print("  [OK] Token 获取成功")

    # 4. 输出链接
    print("\n[4/4] 访问链接（手机同 Wi-Fi 打开）：")
    print("=" * 48)
    local_url = f"http://{BIND_HOST}:{BIND_PORT}/?token={token}"
    print(f"  局域网直连： {local_url}")
    print(f"  Tailscale 域名： https://longz.tailf3c3c1.ts.net/?token={token}")
    print("=" * 48)
    print("  提示：token 每次重启 DSH Web 后会变化，重新运行本脚本即可")
    print("=" * 48)

    # 保持进程运行
    print("\nDSH Web 正在后台运行，按 Ctrl+C 停止。")
    try:
        proc.wait()
    except KeyboardInterrupt:
        proc.terminate()
        print("\nDSH Web 已停止")

if __name__ == "__main__":
    main()
