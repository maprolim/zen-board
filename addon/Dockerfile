ARG BUILD_FROM
FROM ${BUILD_FROM}

# Alpine's own packages: no compiler, no wheels to build on the HA host.
RUN apk add --no-cache python3 py3-aiohttp py3-cryptography

COPY app /app
WORKDIR /app

ARG BUILD_VERSION
ENV ZB_ADDON_VERSION=${BUILD_VERSION} PYTHONDONTWRITEBYTECODE=1

CMD ["python3", "-m", "installer"]
