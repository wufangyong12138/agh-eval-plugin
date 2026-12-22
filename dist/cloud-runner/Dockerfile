FROM node:22-slim

RUN apt-get update && apt-get install -y --no-install-recommends python3 ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY server.mjs ./server.mjs

ENV PORT=8787
ENV HOST=0.0.0.0
EXPOSE 8787

CMD ["node", "server.mjs"]
