@echo off
title Limbfall
cd /d "%~dp0"
echo.
echo   Starting Limbfall...
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Limbfall needs Node.js, and this PC does not have it.
  echo   Install it from https://nodejs.org and start this file again.
  goto stay
)
if not exist "node_modules\vite" (
  echo.
  echo   Some files are missing. Open a terminal in this folder, run  npm install
  echo   and start this file again.
  goto stay
)
node tools\start.mjs
if not errorlevel 1 exit /b 0
echo.
echo   Limbfall could not start. The lines above say why.
:stay
echo.
pause
exit /b 1
