FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
      curl build-essential \
  && rm -rf /var/lib/apt/lists/* \
  && pip install --no-cache-dir "anki>=24.11" "anki-connect-server>=0.1.0" || \
     pip install --no-cache-dir "anki>=24.11"

# Fallback pure implementation if PyPI package name differs
COPY server.py /app/server.py
COPY entrypoint.sh /app/entrypoint.sh
COPY periodic_sync.py /app/periodic_sync.py
RUN chmod +x /app/entrypoint.sh

ENV ANKI_COLLECTION_PATH=/data/collection.anki2 \
    ANKICONNECT_PORT=8765 \
    ANKICONNECT_BIND=0.0.0.0 \
    ANKIWEB_URL=http://anki-sync:8080/ \
    ANKICONNECT_ANKIWEB_USER=admin \
    ANKICONNECT_ANKIWEB_PASS=admin \
    ANKICONNECT_FULL_UPLOAD=true \
    SYNC_PERIOD_SECONDS=300

VOLUME /data
EXPOSE 8765
WORKDIR /app
ENTRYPOINT ["/app/entrypoint.sh"]
