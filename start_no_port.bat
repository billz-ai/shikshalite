@echo off
title Rabsen - ShikshaLite Real-Time Server (Neon Ready)
cd /d "%~dp0backend"
if exist venv\Scripts\activate.bat call venv\Scripts\activate.bat
uvicorn main:app --host 0.0.0.0 --port 80 --reload
pause
