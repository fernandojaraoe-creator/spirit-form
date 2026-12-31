@echo off
setlocal
cd /d "%~dp0"
call Preparar.cmd
if errorlevel 1 goto :fin
set "SPIRIT_HOST=127.0.0.1"
set "SPIRIT_PORT=8000"
set "SPIRIT_PUBLIC_URL=http://127.0.0.1:8000"
set "SPIRIT_ENABLE_SMTP=0"
node src\server.ts
:fin
pause
