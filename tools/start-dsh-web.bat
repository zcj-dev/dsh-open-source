@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion

echo ================================================
echo DSH Web 一键启动（局域网远程连接）
echo ================================================

set DSH_NODE=D:\000\node.exe
set DSH_CLI=C:\Users\chan\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\lib\bin.js
set BIND_HOST=192.168.0.111
set BIND_PORT=3080
set TOKEN_LOG=C:\Users\chan\dsh-web-token.log

echo.
echo [1/4] 检查端口 %BIND_PORT% ...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :%BIND_PORT%') do set OLD_PID=%%a
if defined OLD_PID (
    echo 端口已被占用 (PID: %OLD_PID%)，正在释放...
    taskkill /PID %OLD_PID% /F >nul 2>&1
    timeout /t 3 >nul
    for /f "tokens=5" %%a in ('netstat -ano ^| findstr :%BIND_PORT%') do set OLD_PID=%%a
    if defined OLD_PID (
        echo [FAIL] 端口仍被占用，请手动处理后重试
        exit /b 1
    )
)
echo [OK] 端口已释放

echo.
echo [2/4] 启动 DSH Web 绑定 %BIND_HOST%:%BIND_PORT% ...
if exist %TOKEN_LOG% del %TOKEN_LOG%
start "" /b %DSH_NODE% %DSH_CLI% web --host %BIND_HOST% --port %BIND_PORT% --no-open > %TOKEN_LOG% 2>&1
echo 进程已启动，PID 见 %TOKEN_LOG%

echo.
echo [3/4] 等待 DSH Web 启动并提取 Token ...
set TOKEN=
for /l %%i in (1,1,15) do (
    timeout /t 2 >nul
    if exist %TOKEN_LOG% (
        for /f "tokens=1,2 delims==" %%a in ('findstr /C:"token=" %TOKEN_LOG% 2^>nul') do (
            if not defined TOKEN set TOKEN=%%b
        )
    )
    if defined TOKEN goto gottoken
)
echo [FAIL] 未能获取 Token，查看日志：%TOKEN_LOG%
type %TOKEN_LOG%
exit /b 1

:gottoken
echo [OK] Token 获取成功

echo.
echo [4/4] 访问链接（手机同 Wi-Fi 打开）：
echo ================================================
set LOCAL_URL=http://%BIND_HOST%:%BIND_PORT%/?token=%TOKEN%
echo 局域网直连： %LOCAL_URL%
echo Tailscale 域名： https://longz.tailf3c3c1.ts.net/?token=%TOKEN%
echo ================================================
echo 提示：token 每次重启 DSH Web 后会变化，重新运行本脚本即可
echo ================================================

echo.
pause
