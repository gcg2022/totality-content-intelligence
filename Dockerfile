# One image for the dashboard and the worker. Build: docker compose build
FROM node:22-bookworm-slim AS base
# fonts for the cards drawn by code (resvg uses system fonts)
RUN apt-get update && apt-get install -y --no-install-recommends fonts-inter fonts-dejavu-core ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM base AS run
ENV NODE_ENV=production
COPY --from=build /app /app
RUN useradd --system --uid 1001 tci && mkdir -p /app/storage && chown -R tci /app/storage
USER tci
EXPOSE 3000
CMD ["npm", "start"]
