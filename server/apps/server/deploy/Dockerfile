# W0-3·W2-6: 웹 빌드 + Node 서버를 한 이미지로. 빌드 컨텍스트는 저장소 루트.
#   docker build -f apps/server/deploy/Dockerfile -t yoyo-app .
FROM node:24-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund
COPY packages packages
COPY apps apps
# admin 운영 피드가 tools/dummy 생성기를 import한다 (d-design 병합 후).
COPY tools tools
# 카카오맵 JS 키는 브라우저에 실리는 값이라 빌드 시점에 넣는다(커밋 금지, 배포 환경 변수로만).
ARG VITE_KAKAO_MAP_JS_KEY=""
ENV VITE_KAKAO_MAP_JS_KEY=$VITE_KAKAO_MAP_JS_KEY
RUN npm run build

FROM node:24-slim
WORKDIR /repo
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev --no-audit --no-fund --workspace @yoyo/server --include-workspace-root=false \
 && npm cache clean --force
COPY packages packages
COPY apps/server/src apps/server/src
# PGlite 대체 경로(DATABASE_URL 없을 때)가 db/ 파일을 읽는다.
COPY db db
COPY --from=build /repo/apps/web/node_modules/.yoyo-dist apps/web/node_modules/.yoyo-dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/server/src/index.ts"]
