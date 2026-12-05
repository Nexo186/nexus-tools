@echo off
setlocal
cd /d "%~dp0"

echo.
echo NEXUS Tools - Windows setup
echo ===========================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [FAIL] Node.js was not found.
  echo        Install Node.js 22 or newer from https://nodejs.org/ and run this script again.
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [FAIL] npm was not found. Reinstall Node.js with npm included.
  exit /b 1
)

for /f "tokens=*" %%v in ('node --version') do echo Node.js %%v

echo.
echo Installing application dependencies...
if exist package-lock.json (
  call npm ci --no-audit --no-fund
) else (
  call npm install --no-audit --no-fund
)
if errorlevel 1 goto :failed

echo.
node scripts\check-dependencies.js
if errorlevel 1 goto :failed

echo.
echo Setup complete. Start NEXUS Tools with: npm start
exit /b 0

:failed
echo.
echo Setup failed. See the messages above and the troubleshooting guide in docs\TROUBLESHOOTING.md.
exit /b 1
