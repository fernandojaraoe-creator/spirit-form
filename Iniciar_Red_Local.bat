@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0"
call Preparar.cmd
if errorlevel 1 goto :fin
set "SPIRIT_HOST=0.0.0.0"
set "SPIRIT_PORT=8000"
set "SPIRIT_ENABLE_SMTP=0"
set "SPIRIT_IP=192.168.100.124"
set /p "SPIRIT_IP=IP privada de la PC [192.168.100.124]: "
set "SPIRIT_PUBLIC_URL=http://!SPIRIT_IP!:8000"
node src\server.ts
:fin
pause
