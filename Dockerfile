# syntax=docker/dockerfile:1
FROM node:22-alpine AS ui
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM rust:alpine AS rs
RUN apk add --no-cache build-base
WORKDIR /s
COPY server/ ./
ENV CARGO_BUILD_JOBS=1 RUSTFLAGS="-C target-feature=+crt-static"
# Explicit --target keeps crt-static off proc-macros and build scripts.
RUN T=$(rustc -vV | sed -n "s/^host: //p") && cargo build --release -j 1 --target "$T" && cp "target/$T/release/cv-server" /cv-server

FROM scratch
COPY --from=rs /cv-server /cv-server
COPY --from=ui /app/dist /dist
ENV CV_DB=/data/cv.db CV_SEED=/seed CV_DIST=/dist CV_ADDR=0.0.0.0:8095
EXPOSE 8095
ENTRYPOINT ["/cv-server"]
