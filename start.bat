@echo off
cd /d "%~dp0"
where python >nul 2>nul
if %errorlevel%==0 (
  python serve.py --https
) else (
  echo Python bulunamadi. Lutfen Python kurun veya "npx serve ." kullanin.
  pause
)
