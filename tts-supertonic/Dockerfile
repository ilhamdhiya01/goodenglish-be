# GoodEnglish TTS: Supertonic 3 (sherpa-onnx, int8) on CPU behind a small
# FastAPI app. The model is part of the image, checked against its sha256, so
# nothing is downloaded when a container starts.
#
# MODEL_URL: another copy of the same file, for when sherpa-onnx's is gone.
FROM python:3.12-slim AS model
ARG MODEL_URL=https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2
ADD --checksum=sha256:82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427 \
    ${MODEL_URL} /model.tar.bz2
RUN mkdir /model && python -c "import tarfile; tarfile.open('/model.tar.bz2').extractall('/tmp/m', filter='data')" \
    && mv /tmp/m/*/* /model/

FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    TTS_MODEL_DIR=/model

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY --from=model /model /model
COPY LICENSE-MODEL NOTICE-MODEL /model/
RUN useradd --uid 1001 --create-home --shell /usr/sbin/nologin tts
COPY spoken.py core.py app.py ./

USER tts
EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=5 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health')"

# One worker: the model is in memory once; lines are made one at a time.
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--no-access-log"]
