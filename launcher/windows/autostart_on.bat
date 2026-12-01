@echo off
chcp 65001 >nul
rem パソコンにサインインしたら、予約サーバーが自動で起動するようにします
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0runtime\tools.ps1" -Mode on
if errorlevel 1 (
  echo 自動起動を設定できませんでした。
  pause
  exit /b 1
)
echo 自動起動をオンにしました。次からはパソコンにサインインすると、サーバーが自動で起動します。
echo ※ フォルダを移動したり名前を変えたりしたときは、autostart_on.bat をもう一度開いてください。
echo.
call "%~dp0start.bat"
