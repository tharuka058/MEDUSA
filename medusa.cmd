@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\local.ps1" %*
if errorlevel 1 (
  echo.
  echo MEDUSA could not complete the command. See the message above.
  if "%~1"=="" pause
  exit /b 1
)
