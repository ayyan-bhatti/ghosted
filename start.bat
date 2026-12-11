@echo off
cd /d "%~dp0"
start "" /min cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:4102"
call npm start
pause
