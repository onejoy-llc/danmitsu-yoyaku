@echo off
chcp 65001 >nul
rem 予約サーバーを起動して、管理画面を開きます
cd /d "%~dp0"
curl.exe -s -m 2 http://localhost:8793/api/ping >nul 2>&1
if not errorlevel 1 (
  echo サーバーはすでに動いています。
  goto open
)
echo サーバーを起動しています...
wscript.exe //nologo "%~dp0runtime\run-hidden.vbs"
for /l %%i in (1,1,30) do (
  timeout /t 1 /nobreak >nul
  curl.exe -s -m 1 http://localhost:8793/api/ping >nul 2>&1 && goto open
)
echo.
echo サーバーを起動できませんでした。最後の記録：
echo ----------------------------------------
powershell -NoProfile -Command "Get-Content -LiteralPath '.\data\server.log' -Tail 20 -Encoding UTF8"
echo ----------------------------------------
pause
exit /b 1

:open
start "" http://localhost:8793/admin/
echo.
echo 管理画面を開きました。 予約サイト: http://localhost:8793/
echo このウィンドウは閉じてかまいません（サーバーは動き続けます）。
timeout /t 8 >nul
