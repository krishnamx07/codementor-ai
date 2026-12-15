FROM node:22-bookworm-slim AS frontend
WORKDIR /build
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
ENV VITE_API_BASE_URL=""
RUN npm run build

FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    CODEMENTOR_HOSTED=1 \
    CODEMENTOR_DATA_DIR=/var/data \
    CODEMENTOR_STATIC_DIR=/app/static \
    HF_HOME=/app/model-cache \
    OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ ./
RUN python -c "from services.rag_free import get_embeddings; get_embeddings()"
COPY --from=frontend /build/dist /app/static
RUN mkdir -p /var/data
EXPOSE 10000
CMD ["python", "hosted.py"]
