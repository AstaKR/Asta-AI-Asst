# TinyASR's fast library. The same lines are in both Dockerfiles, so Docker builds it once.
FROM rust:1.100-slim-bookworm AS tinyasr
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
COPY deploy/build-tinyasr.sh /build-tinyasr.sh
RUN sh /build-tinyasr.sh 388ffb2eb7d3ba39d9c6b39272f2d6a47b1dc454 /out

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

COPY constraints.txt /app/constraints.txt
COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt "gunicorn>=23" "psycopg[binary]>=3.2" "redis>=5"

# TinyASR: free speech-to-text (Apache-2.0, 184 MB), chosen in Admin > API keys. Same list as integrations/tinyasr_wasm.py.
# Made first: otherwise --chmod=644 also applies to the folder, and the app's user cannot open it.
RUN mkdir -p /app/tools/tinyasr
ADD --chmod=644 --checksum=sha256:cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30 https://raw.githubusercontent.com/dkaraush/tinyasr/388ffb2eb7d3ba39d9c6b39272f2d6a47b1dc454/LICENSE /app/tools/tinyasr/LICENSE
ADD --chmod=644 --checksum=sha256:02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d https://raw.githubusercontent.com/dkaraush/tinyasr/388ffb2eb7d3ba39d9c6b39272f2d6a47b1dc454/web/tinyasr-relaxed.wasm /app/tools/tinyasr/tinyasr-relaxed.wasm
ADD --chmod=644 --checksum=sha256:4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13 https://raw.githubusercontent.com/dkaraush/tinyasr/388ffb2eb7d3ba39d9c6b39272f2d6a47b1dc454/models/silero_vad.onnx.gz /app/tools/tinyasr/silero_vad.onnx.gz
ADD --chmod=644 --checksum=sha256:3c5a84e8ef21c8245f07a9fe1f3ea2c0bf1366b2a2db7ecc26668d491ecf8e79 https://raw.githubusercontent.com/dkaraush/tinyasr/388ffb2eb7d3ba39d9c6b39272f2d6a47b1dc454/models/tinylid.bin.gz /app/tools/tinyasr/tinylid.bin.gz
ADD --chmod=644 --checksum=sha256:650a602c38c3472f0edc7aed79419fa059dc1b8887dc2e49e2333503add04853 https://raw.githubusercontent.com/dkaraush/tinyasr/388ffb2eb7d3ba39d9c6b39272f2d6a47b1dc454/models/ta-te-kn-ml.tzf.gz /app/tools/tinyasr/ta-te-kn-ml.tzf.gz
ADD --chmod=644 --checksum=sha256:5f537351717b1770462a9d5b5c073e02a8f861b7610afcf517f7b7127cff3840 https://raw.githubusercontent.com/dkaraush/tinyasr/388ffb2eb7d3ba39d9c6b39272f2d6a47b1dc454/models/hi-mr-ur.tzf.gz /app/tools/tinyasr/hi-mr-ur.tzf.gz
ADD --chmod=644 --checksum=sha256:acf676cdf33b97072f83224a5af7af105f1a4d86d7e448b6a4afc5d387cba791 https://raw.githubusercontent.com/dkaraush/tinyasr/388ffb2eb7d3ba39d9c6b39272f2d6a47b1dc454/models/bn.tzf.gz /app/tools/tinyasr/bn.tzf.gz
ADD --chmod=644 --checksum=sha256:5199fb8981ed019731d7baa1b078043607814b9c10ee76f0ef741a4583d9c83d https://raw.githubusercontent.com/dkaraush/tinyasr/388ffb2eb7d3ba39d9c6b39272f2d6a47b1dc454/models/gu-bn-pa-si-or-as.tzf.gz /app/tools/tinyasr/gu-bn-pa-si-or-as.tzf.gz
ADD --chmod=644 --checksum=sha256:5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53 https://raw.githubusercontent.com/dkaraush/tinyasr/388ffb2eb7d3ba39d9c6b39272f2d6a47b1dc454/models/en-ru-uk.tzf.gz /app/tools/tinyasr/en-ru-uk.tzf.gz
COPY --from=tinyasr --chmod=644 /out/libtinyasr.so /app/tools/tinyasr/libtinyasr.so

COPY backend /app/backend
WORKDIR /app/backend

RUN useradd --create-home appuser && mkdir -p /app/media /app/backend/staticfiles && chown appuser /app/media /app/backend/staticfiles
USER appuser

EXPOSE 8000
# Migrations + static files on start, then gunicorn.
# Local AI on a CPU can take minutes (first model load, assistant answers), so allow 10 minutes per request
# (gunicorn's default is 30 s) and use threads so slow requests don't block the rest of the site.
CMD ["sh", "-c", "python manage.py migrate --noinput && python manage.py collectstatic --noinput && gunicorn config.wsgi:application --bind 0.0.0.0:8000 --workers 3 --threads 4 --timeout 600 --access-logfile -"]
