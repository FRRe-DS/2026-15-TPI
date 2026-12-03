# Front de M4 (mismo commit que la imagen publicada) con una capa de solo
# lectura que muestra en su mapa los conductores informados por M3.
FROM node:22-alpine AS build

ARG M4_COMMIT=2441ad91c5e807633c8294810ebdcc8e5d082610
RUN apk add --no-cache git
WORKDIR /m4
RUN git init -q . \
 && git remote add origin https://github.com/FRRe-DS/2026-03-TPI.git \
 && git fetch -q --depth 1 origin "$M4_COMMIT" \
 && git checkout -q FETCH_HEAD

COPY ConductorEnVivo.tsx frontend/src/mapa/ConductorEnVivo.tsx
WORKDIR /m4/frontend
RUN sed -i "1i import { ConductorEnVivo } from './ConductorEnVivo'" src/mapa/MapaCompartido.tsx \
 && sed -i 's#<ManejadorClicks />#<ManejadorClicks />\n      <ConductorEnVivo />#' src/mapa/MapaCompartido.tsx \
 && grep -q '<ConductorEnVivo />' src/mapa/MapaCompartido.tsx \
 && sed -i 's#^\(\s*\)location /api {#\1location /demo/posiciones {\n\1    proxy_pass http://m4-posiciones:8090;\n\1}\n\n\1location /api {#' nginx.conf.template \
 && grep -q 'm4-posiciones' nginx.conf.template \
 && npm ci --no-audit --no-fund \
 && npm run build

FROM nginxinc/nginx-unprivileged:1.27-alpine
ENV API_UPSTREAM=http://api:8000 \
    NGINX_ENVSUBST_FILTER=API_UPSTREAM
COPY --from=build /m4/frontend/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /m4/frontend/dist /usr/share/nginx/html
USER nginx
EXPOSE 8080
