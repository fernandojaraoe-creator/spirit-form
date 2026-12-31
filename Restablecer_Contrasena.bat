@echo off
setlocal
cd /d "%~dp0"
echo Cierre el servidor Spirit antes de restablecer la clave.
choice /M "Continuar"
if errorlevel 2 exit /b
call Preparar.cmd
if errorlevel 1 goto :fin
node src\server.ts --reset-password
:fin
pause
