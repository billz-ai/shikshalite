@echo off
title ShikshaLite by Rabsen (Zero-Build Local Server)
set USE_BOOTSTRAP_DASHBOARD=true
echo Starting ShikshaLite Zero-Build FastAPI Server on http://localhost:8000 ...
echo   Marketing Site : http://localhost:8000/
echo   Admin Login    : http://localhost:8000/login/admin
echo   Mgmt Login     : http://localhost:8000/login/management
echo   Dashboard      : http://localhost:8000/dashboard
uvicorn main:app --app-dir backend --host 0.0.0.0 --port 8000
pause
