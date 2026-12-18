# yoyo-vercel-app 브랜치를 그대로 빌드해 EC2에서 서빙한다. 컨텍스트 = 이 폴더, src = 그 브랜치 체크아웃 폴더.
#   docker build --build-context src=<yoyo-vercel-app 폴더> apps/server/deploy/vapp
FROM node:24-slim AS build
WORKDIR /app
COPY --from=src package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY --from=src . .
ARG VITE_TMAP_KEY=""
ENV VITE_TMAP_KEY=$VITE_TMAP_KEY
# 카카오 지도 JavaScript 키(빌드 때 번들에 들어간다). 비면 앱이 오픈스트리트맵으로 대신 보여 준다.
ARG VITE_KAKAO_MAP_KEY=""
ENV VITE_KAKAO_MAP_KEY=$VITE_KAKAO_MAP_KEY
RUN npx tsc && npx vite build
# 정적 대시보드(admin.html · owner*.html)의 카카오 키 자리표시를 같은 키로 채운다. 키가 없으면 그대로 두고, 화면은 기본 지도로 보여 준다.
RUN if [ -n "$VITE_KAKAO_MAP_KEY" ]; then for f in dist/client/admin.html dist/client/owner*.html; do [ -f "$f" ] && sed -i "s/__KAKAO_JS_KEY__/$VITE_KAKAO_MAP_KEY/g" "$f"; done; fi; true

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3001
COPY --from=build /app/dist/client dist/client
COPY --from=build /app/api api
COPY --from=build /app/vercel.json vercel.json
COPY server.mjs server.mjs
RUN printf '{"type":"module"}' > package.json
USER node
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=3s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3001/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.mjs"]
