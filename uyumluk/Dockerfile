# uyumluk: zero-dependency Node app, so the image is just node + the source.
# Build: docker build -t uyumluk .
# Run:   docker run -p 3000:3000 -v uyumluk-data:/data -e PUBLIC_URL=https://uyumluk.example uyumluk
FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DATA_DIR=/data

WORKDIR /app

# no npm install: there are no dependencies
COPY --chown=root:root package.json ./
COPY --chown=root:root server ./server
COPY --chown=root:root shared ./shared
COPY --chown=root:root public ./public
COPY --chown=root:root scripts ./scripts

# the database and secret.key live on the volume, owned by the unprivileged "node" user
RUN mkdir -p /data && chown node:node /data && node -e "const [a,b]=process.versions.node.split('.').map(Number); if (a < 22 || (a === 22 && b < 13)) { console.error('node >= 22.13 gerekli'); process.exit(1); }"
VOLUME ["/data"]

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"

CMD ["node","--disable-warning=ExperimentalWarning","server/index.js"]
