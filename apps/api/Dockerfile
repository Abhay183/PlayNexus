# PlayNexus API – multi-stage build. Build context: repository root.
FROM node:22-alpine AS deps
WORKDIR /app
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --filter api...

FROM deps AS build
COPY apps/api apps/api
# The seed reads game metadata from the web app's game folders.
COPY apps/web/src/games apps/web/src/games
RUN pnpm --filter api exec prisma generate && pnpm --filter api build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
RUN corepack enable && addgroup -S app && adduser -S app -G app
COPY --from=build /app /app
USER app
WORKDIR /app/apps/api
EXPOSE 4000
# Apply pending migrations, then start. (Run the seed once manually: pnpm prisma:seed)
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main.js"]
