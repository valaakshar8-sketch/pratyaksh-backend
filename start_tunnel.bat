@echo off
echo ========================================
echo   PRATYAKSH BACKEND + CLOUDFLARE TUNNEL
echo ========================================
echo.
echo [1/2] Starting Pratyaksh backend on port 3000...
start "Pratyaksh Backend" cmd /k "cd /d %~dp0 && node index.js"
timeout /t 3 /nobreak >nul

echo [2/2] Starting Cloudflare tunnel...
echo The public HTTPS URL will appear below (look for "trycloudflare.com"):
echo.
cloudflared tunnel --url http://localhost:3000 --no-autoupdate
