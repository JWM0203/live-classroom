@echo off
setlocal EnableExtensions
chcp 65001 >nul
title 流式课堂
cd /d "%~dp0"

rem ------------------------------------------------------------------
rem  流式课堂 快捷启动
rem    双击              = 生产模式（首次自动构建；之后直接启动）
rem    start-classroom.bat dev    = 开发模式（改代码时用，热更新）
rem    start-classroom.bat build  = 强制重新构建后启动（拉了新代码后用）
rem    start-classroom.bat check  = 只做环境检查，不启动
rem    第二个参数可指定端口，例如  start-classroom.bat start 3001
rem ------------------------------------------------------------------

set "MODE=%~1"
if "%MODE%"=="" set "MODE=start"
set "PORT=%~2"
if "%PORT%"=="" set "PORT=3000"

echo.
echo  ==== 流式课堂 快捷启动 ====
echo  模式: %MODE%   端口: %PORT%
echo  （start = 生产模式 / dev = 开发模式 / build = 重新构建后启动 / check = 只检查）
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo  [错误] 没找到 node。请安装 Node.js 24，然后重新打开这个窗口。
  goto :fail
)
where npm >nul 2>nul
if errorlevel 1 (
  echo  [错误] 没找到 npm。
  goto :fail
)
for /f "delims=" %%v in ('node --version') do set "NODEV=%%v"
echo  Node %NODEV%

if not exist ".env.local" (
  echo  [错误] 缺少 .env.local。请把 .env.example 复制为 .env.local，填入 FAL_KEY 后再运行。
  goto :fail
)
findstr /r /c:"^FAL_KEY=.." .env.local >nul
if errorlevel 1 (
  echo  [提醒] .env.local 里 FAL_KEY 是空的：录播可用，对话生成不可用。
) else (
  echo  FAL_KEY 已配置（对话生成会花钱：一节 60 秒课 = 12 段付费视频）
)
findstr /r /c:"^CLASSROOM_DISABLE_LIVE=1" .env.local >nul
if not errorlevel 1 echo  [提醒] CLASSROOM_DISABLE_LIVE=1：生成入口已关闭，只能录播。

if not exist "node_modules\next\package.json" (
  echo  首次运行：安装依赖（npm ci），大约 1 分钟...
  call npm ci --no-audit --no-fund
  if errorlevel 1 goto :fail
)

if /i "%MODE%"=="check" goto :check_ok
if /i "%MODE%"=="dev"   goto :dev
if /i "%MODE%"=="build" goto :build
if /i "%MODE%"=="start" goto :start
echo  [错误] 未知模式 "%MODE%"。可用: start / dev / build / check
goto :fail

:build
call :port_check
if errorlevel 1 goto :fail
echo  正在构建生产版本（约 1–2 分钟）...
call npm run build
if errorlevel 1 goto :fail
goto :serve

:start
call :port_check
if errorlevel 1 goto :fail
if not exist ".next\BUILD_ID" (
  echo  还没有生产构建，先构建一次（约 1–2 分钟）...
  call npm run build
  if errorlevel 1 goto :fail
) else (
  echo  使用已有构建。改过源码或拉了新代码后请用:  %~nx0 build
)
goto :serve

:serve
call :open_browser
echo.
echo  生产模式启动中: http://localhost:%PORT%    （关掉这个窗口或按 Ctrl+C 即停止）
echo.
call npx next start -p %PORT%
goto :end

:dev
call :port_check
if errorlevel 1 goto :fail
call :open_browser
echo.
echo  开发模式启动中: http://localhost:%PORT%    （关掉这个窗口或按 Ctrl+C 即停止）
echo.
call npm run dev -- -p %PORT%
goto :end

:port_check
set "BUSYPID="
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /r /c:":%PORT% .*LISTENING"') do if not defined BUSYPID set "BUSYPID=%%p"
if not defined BUSYPID exit /b 0
echo  [提醒] 端口 %PORT% 已被占用（PID %BUSYPID%），多半是上次没关的服务。
choice /c YN /n /m "  结束它并继续？[Y/N] "
if errorlevel 2 (
  echo  已取消。可以换端口:  %~nx0 %MODE% 3001
  exit /b 1
)
taskkill /PID %BUSYPID% /F >nul 2>nul
timeout /t 1 >nul
exit /b 0

:open_browser
rem 等服务答应了再开浏览器（最多等 3 分钟），避免打开一个打不开的页面。
start "" /min powershell -NoProfile -ExecutionPolicy Bypass -Command "for($i=0;$i -lt 180;$i++){try{$r=Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:%PORT%/' -TimeoutSec 2; if($r.StatusCode -eq 200){break}}catch{}; Start-Sleep -Seconds 1}; Start-Process 'http://localhost:%PORT%/'"
exit /b 0

:check_ok
echo.
echo  检查通过（check 模式不启动服务）。
goto :end

:fail
echo.
echo  启动失败，见上方提示。
pause
exit /b 1

:end
endlocal
