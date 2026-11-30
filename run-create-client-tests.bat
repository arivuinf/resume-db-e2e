@echo off
REM Runs the Create Client popup tests in a visible Chromium window.
cd /d "%~dp0"

if not exist node_modules (
  echo Installing packages...
  call npm install || goto :fail
  call npx playwright install chromium || goto :fail
)

if not exist .auth\user.json (
  echo.
  echo A browser will open: log in to staging, then CLOSE that window to continue.
  call npm run auth || goto :fail
)

echo.
echo Running Create Client popup tests in Chromium...
call npx playwright test create-client-popup.spec.ts --headed --project=chromium

echo.
echo Opening the HTML report...
call npx playwright show-report
goto :eof

:fail
echo.
echo Setup failed - see the error above.
pause
