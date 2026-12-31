# Everything npm run verify needs, the same on every machine. It never holds a key: local test keys are made when it runs.
#   docker build -f infra/docker/Dockerfile -t vow-check .
#   docker run --rm --init --shm-size=1g --network=none -v "$PWD/reports:/app/reports" vow-check
FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS node
FROM mcr.microsoft.com/playwright:v1.66.1-noble@sha256:6e51ecafc37cbc4a35e851b5610767561f89e7f0de7d2e91032b74a24f854199
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/npm
# libnss-myhostname makes every *.localhost address mean this machine, as macOS and Chrome already do.
RUN ln -sf ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm && ln -sf ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
 && apt-get update && apt-get install -y --no-install-recommends libnss-myhostname perl && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /app/reports && chown -R pwuser:pwuser /app
ENV BROWSER_CHANNEL=chromium WRANGLER_SEND_METRICS=false NO_COLOR=1 CI=1
WORKDIR /app
USER pwuser
COPY --chown=pwuser:pwuser package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY --chown=pwuser:pwuser . .
CMD ["npm", "run", "verify"]
