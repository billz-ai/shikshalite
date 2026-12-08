@echo off
taskkill /FI "WINDOWTITLE eq ShikshaLite Backend (Port 8000)*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq ShikshaLite Teacher App (Port 5173)*" /T /F >nul 2>&1
docker stop shikshalite-db
echo ShikshaLite stopped cleanly.
pause