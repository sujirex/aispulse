FROM golang:1.27-alpine AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o aispulse .

FROM alpine:latest
RUN apk --no-cache upgrade && apk --no-cache add ca-certificates \
    && adduser -D -H -u 10001 app
WORKDIR /app
COPY --from=builder /app/aispulse .
USER app
EXPOSE 8080
CMD ["./aispulse", "-addr", ":8080", "-sim"]
