@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0docker\start-local.ps1"
set "result=%ERRORLEVEL%"
if not "%result%"=="0" echo Docker setup stopped. Read the error above; no existing database was overwritten.
pause
exit /b %result%
