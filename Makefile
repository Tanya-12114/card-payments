.PHONY: up down logs test psql clean
up:      ; docker compose up --build -d && echo "dashboard: http://localhost:3000   api docs: http://localhost:8000/docs"
down:    ; docker compose down
logs:    ; docker compose logs -f api worker
test:    ; docker compose --profile test run --rm --build test   # backend tests; the frontend image build runs its own tests
psql:    ; docker compose exec db psql -U $${POSTGRES_USER:-payments} $${POSTGRES_DB:-payments}
clean:   ; docker compose --profile test down -v
web-dev: ; cd frontend && npm install && npm run dev   # hot-reload UI on :5173, proxies /v1 to a local API on :8000
