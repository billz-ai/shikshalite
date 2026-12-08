@echo off
title ShikshaLite Launcher

echo [1/5] Checking Docker Desktop status...
docker info >nul 2>&1
if errorlevel 1 (
    echo Docker is not running. Launching Docker Desktop...
    if exist "C:\Program Files\Docker\Docker\Docker Desktop.exe" (
        start "" "C:\Program Files\Docker\Docker\Docker Desktop.exe"
    ) else (
        start "" "%LocalAppData%\Docker\Docker Desktop.exe"
    )
)

:wait_docker
docker info >nul 2>&1
if errorlevel 1 (
    echo Waiting for Docker engine to initialize...
    timeout /t 3 /nobreak >nul
    goto wait_docker
)

echo [2/5] Starting Docker PostgreSQL container...
docker start shikshalite-db

echo [3/5] Launching FastAPI Website and API on port 8000...
start "ShikshaLite Backend (Port 8000)" cmd /k "cd /d E:\shikshalite\backend && call venv\Scripts\activate.bat && uvicorn main:app --reload --port 8000"

echo [4/5] Launching React Teacher App on port 5173...
start "ShikshaLite Teacher App (Port 5173)" cmd /k "cd /d E:\shikshalite\frontend && npm run dev"

echo [5/5] Opening browser tabs...
timeout /t 4 /nobreak >nul
start http://localhost:5173
start http://127.0.0.1:8000/prototype