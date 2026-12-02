# MinIO Community Edition is distributed as source. Build the pinned upstream release.
FROM golang:1.24-alpine AS build
RUN apk add --no-cache git
ENV CGO_ENABLED=0 GOBIN=/out
RUN go install github.com/minio/minio@RELEASE.2025-09-07T16-13-09Z

FROM alpine:3.22
RUN apk add --no-cache ca-certificates && addgroup -g 1000 minio && adduser -D -u 1000 -G minio minio \
    && mkdir /data && chown minio:minio /data
COPY --from=build /out/minio /usr/local/bin/minio
USER minio
EXPOSE 9000 9001
ENTRYPOINT ["minio"]
