# syntax=docker/dockerfile:1
# Black Ticket: UNA imagen con API, worker, web, admin y taquilla.
# Cada contenedor del compose la arranca con otro comando. Así el servidor guarda una
# sola copia de node_modules (el disco del Hetzner va justo) en vez de cinco.
#
# Se construye en la laptop desde la raíz del repo:
#   docker build -f infra/servidor/Dockerfile -t blackticket:<commit> .
# y se manda al servidor con `docker save | ssh docker load` (ver desplegar.sh).

FROM node:22-alpine AS construir

RUN apk add --no-cache openssl && npm install -g pnpm@10.30.3

WORKDIR /app
COPY . .

RUN --mount=type=cache,id=boletera-pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

# Dominios públicos. El navegador habla con el API en su mismo origen (/api/v1), así la
# cookie del portero viaja sola y la cabecera Authorization queda libre para el JWT.
ARG WEB_HOST=boletos.blackticketapp.com
ARG ADMIN_HOST=admin.blackticketapp.com
ARG TAQUILLA_HOST=taquilla.blackticketapp.com

ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_ENVIRONMENT=prueba \
    API_INTERNAL_URL=http://bt-api:4000/api/v1

RUN pnpm -r --filter "./packages/**" --if-present run build && \
    pnpm --filter @boletera/api run build

# Pago con tarjeta dentro de la página (ventana de CentumPay incrustada). Adam lo encendió el
# 18-12-2026; con 0 se vuelve a abrir CentumPay en su propia página.
ARG PAGO_INCRUSTADO=1
RUN NEXT_PUBLIC_API_URL=https://${WEB_HOST}/api/v1 \
    NEXT_PUBLIC_WEB_URL=https://${WEB_HOST} \
    NEXT_PUBLIC_PAGO_INCRUSTADO=${PAGO_INCRUSTADO} \
    pnpm --filter @boletera/web run build

RUN NEXT_PUBLIC_API_URL=https://${ADMIN_HOST}/api/v1 \
    NEXT_PUBLIC_ADMIN_API_URL=https://${ADMIN_HOST}/api/v1 \
    NEXT_PUBLIC_WEB_URL=https://${WEB_HOST} \
    NEXT_PUBLIC_TAQUILLA_URL=https://${TAQUILLA_HOST} \
    pnpm --filter @boletera/admin run build

RUN NEXT_PUBLIC_API_URL=https://${TAQUILLA_HOST}/api/v1 \
    NEXT_PUBLIC_WEB_URL=https://${WEB_HOST} \
    pnpm --filter @boletera/taquilla run build

# Fuera lo que solo sirve para construir: cachés de Next y de turbo, fuentes de las apps
# nativas y binarios de plataformas que el servidor no usa.
RUN rm -rf apps/*/.next/cache /root/.cache node_modules/.cache \
      node_modules/.pnpm/@turbo+* node_modules/.pnpm/jsc-android@* \
      node_modules/.pnpm/react-native@*/node_modules/react-native/android \
      node_modules/.pnpm/react-native@*/node_modules/react-native/ReactAndroid \
      node_modules/.pnpm/react-native@*/node_modules/react-native/sdks

# Imagen final: una sola capa con el resultado, sin las capas intermedias del build
# (la imagen de una etapa pesaba 3.2 GB por apilar COPY + install + builds).
FROM node:22-alpine
# Fuentes para el arte de los eventos (sharp dibuja el SVG del póster con fontconfig).
RUN apk add --no-cache openssl fontconfig font-inter font-dejavu && npm install -g pnpm@10.30.3
WORKDIR /app
COPY --from=construir /app /app

# El portero no depende del monorepo; viaja en la misma imagen para no crear otra.
COPY infra/servidor/portero /portero

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000
# Sin CMD útil a propósito: cada servicio del compose dice qué arranca.
CMD ["node", "-e", "console.error('Indica el comando en el compose'); process.exit(1)"]
