# syntax=docker/dockerfile:1
# 빌드: docker build -t planny-web .
# 실행: docker run -p 3000:3000 -e PLANNY_SERVER_URL=http://server:8080 planny-web

# 1) 의존성 설치 단계: 루트와 @planny/core 워크스페이스 의존성을 설치한다
FROM node:22-bookworm-slim AS deps
WORKDIR /workspace
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/package.json
RUN --mount=type=cache,target=/root/.npm npm ci

# 2) 프로덕션 빌드 단계: Next.js standalone 번들을 만든다
FROM node:22-bookworm-slim AS build
WORKDIR /workspace
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /workspace/node_modules ./node_modules
COPY package.json package-lock.json next.config.ts tsconfig.json ./
COPY packages/core ./packages/core
COPY public ./public
COPY src ./src
RUN npm run build

# 3) 실행 단계: standalone 런타임만 담고 root가 아닌 사용자로 실행한다
FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

RUN useradd --system --uid 10001 --user-group --no-create-home --shell /usr/sbin/nologin planny

COPY --from=build --chown=planny:planny /workspace/public ./public
COPY --from=build --chown=planny:planny /workspace/.next/standalone ./
COPY --from=build --chown=planny:planny /workspace/.next/static ./.next/static

USER planny
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/status').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

CMD ["node", "server.js"]
