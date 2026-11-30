.PHONY: dev preview-web check

API_TARGET ?= http://127.0.0.1:8000
OPS_TARGET ?= $(API_TARGET)

# Local frontend dev (anyone can run directly against shared BOE :8000)
dev:
	cd frontend && VITE_APP_ENV=boe VITE_DATA_MODE=live pnpm dev

# Isolated loopback preview on Node 1 (pair with: ssh -N -L 5173:127.0.0.1:5173 118.145.147.65)
preview-web:
	cd frontend && VITE_APP_ENV=boe VITE_DATA_MODE=live VITE_API_TARGET=$(API_TARGET) VITE_OPS_TARGET=$(OPS_TARGET) pnpm dev --host 127.0.0.1 --port 5173

# Local mirror of CI checks
check:
	cd backend && go vet ./... && CGO_ENABLED=0 go build -o /tmp/check-api ./cmd/server && CGO_ENABLED=0 go build -o /tmp/check-ops ./cmd/ops-server && CGO_ENABLED=0 go build -o /tmp/check-ci ./cmd/ci-runner && rm -f /tmp/check-api /tmp/check-ops /tmp/check-ci
	cd frontend && pnpm typecheck && VITE_DATA_MODE=live VITE_APP_ENV=boe pnpm build && VITE_DATA_MODE=live VITE_APP_ENV=prod pnpm build
