@echo off
chcp 65001 >nul
rem 自動起動をやめます（サーバーも止まります）
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0runtime\tools.ps1" -Mode off
echo 自動起動をオフにして、サーバーを止めました。
echo 使うときは start.bat を開いてください。
pause
