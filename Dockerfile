# 1. build the website
FROM node:24-alpine AS web
WORKDIR /web
COPY frontend/package*.json ./
RUN npm ci --ignore-scripts
COPY frontend/ ./
RUN npm run build

# 2. the server, which also serves the built website
FROM python:3.11-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 WEB_DIR=/app/web
WORKDIR /app
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/app ./app
COPY --from=web /web/dist ./web
# Not root: a break-in gets an account that can't change the program.
RUN useradd --system --no-create-home interval
USER interval
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s CMD ["python", "-c", "import urllib.request as u, os; u.urlopen('http://127.0.0.1:' + os.environ.get('PORT', '8000') + '/api/health', timeout=4)"]
# ONE process: rate limits and live sockets live in its memory.
# Behind a proxy, set FORWARDED_ALLOW_IPS to the proxy's address.
CMD ["sh", "-c", "exec uvicorn app.main:create --factory --host 0.0.0.0 --port ${PORT:-8000} --workers 1"]
