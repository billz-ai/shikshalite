FROM python:3.11-slim
WORKDIR /app
ENV COMPANY_NAME=Rabsen
ENV PRODUCT_NAME=ShikshaLite
ENV NEON_PROJECT_NAME=shikshalite
ENV USE_BOOTSTRAP_DASHBOARD=true
COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY backend/ ./backend/
COPY dashboard/ ./dashboard/
COPY website/ ./website/
COPY prototype/ ./prototype/
EXPOSE 8000
CMD ["sh", "-c", "uvicorn main:app --app-dir backend --host 0.0.0.0 --port ${PORT:-8000}"]
