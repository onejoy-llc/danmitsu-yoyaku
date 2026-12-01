@echo off
chcp 65001 >nul
rem 予約サーバーを止めます（自動起動がオンの場合、次にサインインしたときにまた起動します）
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0runtime\tools.ps1" -Mode stop
echo サーバーを止めました。
timeout /t 5 >nul
