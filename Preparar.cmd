@echo off
where node >nul 2>nul
if errorlevel 1 goto :node
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>24||(a===24&&b>=11)?0:1)"
if errorlevel 1 goto :node
if exist node_modules\.package-lock.json exit /b 0
echo Instalando dependencias de Spirit...
call npm ci --omit=dev --no-fund --no-audit --ignore-scripts
if errorlevel 1 exit /b 1
exit /b 0
:node
echo Instala Node.js 24 LTS ^(24.11 o posterior^) desde https://nodejs.org/
exit /b 1
