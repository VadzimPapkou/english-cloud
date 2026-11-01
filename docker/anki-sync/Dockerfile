FROM python:3.11-slim

RUN apt-get update && apt-get install -y --no-install-recommends wget \
  && rm -rf /var/lib/apt/lists/* \
  && pip install --no-cache-dir "anki>=24.11"

ENV SYNC_USER1=admin:admin \
    SYNC_HOST=0.0.0.0 \
    SYNC_PORT=8080 \
    SYNC_BASE=/anki_data

RUN mkdir -p /anki_data
VOLUME /anki_data
EXPOSE 8080

CMD ["python", "-m", "anki.syncserver"]
