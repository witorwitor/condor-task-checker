@echo off
rem Opens the task checker from an address on this computer (http://localhost:8123).
rem Chrome remembers access to folders only for such an address, not for a page opened from the disk.
rem Needs Python. Only this computer can reach the address. Close the "Task checker" window to stop it.
cd /d "%~dp0"
curl -s -o nul http://127.0.0.1:8123/ && goto open
set "PY=python"
where py >nul 2>nul && set "PY=py"
%PY% -c "import http.server" >nul 2>nul
if errorlevel 1 (
  echo Python was not found, so the task checker cannot be started this way.
  echo You can still open "Task checker v0.5.html" itself.
  pause
  exit /b 1
)
start "Task checker" /min %PY% -m http.server 8123 --bind 127.0.0.1
ping -n 3 127.0.0.1 >nul
:open
start "" "http://localhost:8123/Task%%20checker%%20v0.5.html"
