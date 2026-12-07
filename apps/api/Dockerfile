# ==============================================================================
# Stage 1: Pure-Go 1.24 Static Builder (CGO_ENABLED=0)
# ==============================================================================
FROM golang:1.24-alpine AS builder

RUN apk add --no-cache ca-certificates tzdata upx

WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download && go mod verify

COPY . .

# Build seed-builder and compile Milestone 1 curated dictionary DB if present
RUN mkdir -p /out/data && \
    if [ -d "./cmd/seed-builder" ]; then \
      CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/seed-builder ./cmd/seed-builder && \
      /out/seed-builder --input=./seed/m1-curated --output=/out/data/duro_dict.db; \
    else \
      touch /out/data/duro_dict.db; \
    fi

# Build static API server binary (< 25MB total image size)
ARG TARGETOS=linux
ARG TARGETARCH=amd64
RUN CGO_ENABLED=0 GOOS=${TARGETOS} GOARCH=${TARGETARCH} \
    go build -trimpath -ldflags="-s -w -buildid=" -o /out/duro-api ./cmd/server && \
    upx --best --lzma /out/duro-api

# ==============================================================================
# Stage 2: Minimal Distroless Static Runtime (Non-Root ~2.2MB base)
# ==============================================================================
FROM gcr.io/distroless/static-debian12:nonroot

WORKDIR /app
COPY --from=builder /out/duro-api /app/duro-api
COPY --from=builder --chown=nonroot:nonroot /out/data/duro_dict.db /app/seed/duro_dict.db

ENV PORT=8080 \
    DURO_ENV=production \
    DURO_DICT_DB_PATH=/app/seed/duro_dict.db \
    DURO_RUNTIME_DB_PATH=/tmp/duro_runtime.db

EXPOSE 8080
USER nonroot:nonroot

ENTRYPOINT ["/app/duro-api"]
