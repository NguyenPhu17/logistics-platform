# Multi-Branch Warehouse Management & Real-Time Delivery Platform

A multi-branch warehouse and logistics web platform that tracks stock imports, exports, and balances by batch and expiration date (**FEFO — First Expired, First Out**), dispatches delivery orders using a **real-time State Machine**, exports large **Excel/PDF** reports asynchronously via **RabbitMQ**, and includes **Production Docker** infrastructure, **Monitoring (Prometheus + Grafana)**, and **GitHub Actions CI/CD**.

---

## Table of Contents

- [1. Key Features](#1-key-features)
- [2. Architecture & Tech Stack](#2-architecture--tech-stack)
- [3. Directory Structure](#3-directory-structure)
- [4. Running in Development](#4-running-in-development)
- [5. Testing & Building](#5-testing--building)
- [6. Production Deployment & Monitoring](#6-production-deployment--monitoring)
- [7. CI/CD & Rollback](#7-cicd--rollback)
- [8. References](#8-references)

---

## 1. Key Features

- **Authentication & Authorization (JWT + RBAC + Branch Scoping)**:
  - Supports 3 roles: `ADMIN`, `WAREHOUSE_MANAGER`, `DISPATCHER`.
  - Access Token + Refresh Token rotation, with session revocation on logout via a Redis blacklist.
  - Automatic data isolation by `branch_id` for non-`ADMIN` accounts.
- **Catalog & Batch Management**:
  - Manages warehouse branches (`branches`), SKU-based products (`products`), and batches (`product_batches`) with manufacturing date, expiration date, on-hand quantity (`quantity_on_hand`), and reserved quantity (`quantity_reserved`).
  - Alerts for products below `min_stock_threshold` and expiring batches.
- **Anti-Negative Stock Import, Export & Adjustment**:
  - Supports exporting stock from a specific batch or automatic **FEFO** allocation.
  - All inventory-mutating operations run inside a PostgreSQL transaction with row-level locking (`SELECT ... ORDER BY id ASC FOR UPDATE` to prevent race conditions and deadlocks), combined with DB-level `CHECK` constraints and an append-only `stock_movements` ledger.
  - Aggregated inventory via the SQL view `v_branch_product_inventory` backed by Redis caching and automatic invalidation.
- **Delivery Orders & Real-Time Updates (Socket.IO)**:
  - Strict State Machine lifecycle: `PENDING → PICKING → SHIPPING → DELIVERED / FAILED` (invalid transitions are rejected with HTTP `409 Conflict`).
  - Reserves stock on order creation (`PENDING`), deducts actual on-hand stock upon dispatch (`PICKING → SHIPPING`), and releases reservations or restocks items on failure (`FAILED`).
  - Records full status transition history (`delivery_status_histories`) and pushes real-time events (`delivery.created`, `delivery.status_updated`, `inventory.updated`, `report.status_updated`) over Socket.IO namespace `/realtime` with branch- and user-scoped rooms.
- **Background Report Exports (RabbitMQ Worker)**:
  - Supports 4 report types (`INVENTORY_SUMMARY`, `STOCK_MOVEMENTS`, `DELIVERY_ORDERS`, `EXPIRING_BATCHES`) in `.xlsx` (ExcelJS) and `.pdf` (PDFKit) formats.
  - `POST /api/v1/reports` responds immediately with `202 Accepted`; an independent worker reads data in batches, writes the output file, and publishes completion notifications via Redis Pub/Sub → Socket.IO.
- **Infrastructure, Monitoring & CI/CD (Phase 2)**:
  - Multi-stage Dockerfiles for Backend API, Backend Worker, Prisma Migrator, and Frontend SPA.
  - Docker network isolation (`public_net` exposes only Nginx over HTTP; `internal_net` isolates API, Worker, PostgreSQL, Redis, and RabbitMQ).
  - Monitoring stack with Prometheus, Grafana (pre-provisioned dashboard), Node Exporter, and cAdvisor; API exposes `/metrics` internally.
  - GitHub Actions workflows for CI, CD (build/push to GHCR + SSH deployment), and image-tag-based Rollback.

---

## 2. Architecture & Tech Stack

```mermaid
flowchart LR
    Browser["Web Client\n(React + Vite + Tailwind)"] -->|HTTP / WS| Nginx["Nginx Reverse Proxy\n(public_net)"]
    Nginx -->|/api/v1 & /socket.io| API["NestJS API Server\n(internal_net)"]
    Nginx -->|/| FE["Frontend Static\n(Nginx SPA)"]

    API --> PG[("PostgreSQL 16\n(Prisma + Row Locking)")]
    API --> Redis[("Redis 7\n(Cache / Blacklist / PubSub)")]
    API -->|Enqueue Job| RMQ[("RabbitMQ 3.13\n(report.export.queue)")]

    RMQ -->|Consume| Worker["NestJS Report Worker"]
    Worker --> PG
    Worker -->|Publish Status| Redis
    Worker -->|Write XLSX/PDF| Storage[("Shared Reports Volume")]
    API -->|Stream Download| Storage

    Prom["Prometheus"] -->|Scrape /metrics| API
    Prom -->|Scrape :15692| RMQ
    Prom --> NE["Node Exporter"]
    Prom --> cAdv["cAdvisor"]
    Grafana["Grafana"] --> Prom
```

| Component | Technology |
| :--- | :--- |
| **Frontend** | React 19, Vite, TypeScript, Tailwind CSS, React Router, Axios, Socket.IO Client |
| **Backend** | NestJS 11 (TypeScript), Prisma ORM, ExcelJS, PDFKit, `prom-client`, Socket.IO |
| **Database** | PostgreSQL 16 |
| **Cache & Pub/Sub** | Redis 7 (`ioredis`) |
| **Message Broker** | RabbitMQ 3.13 (`amqplib`) |
| **Reverse Proxy & Containers** | Nginx 1.27, Docker, Docker Compose |
| **Monitoring** | Prometheus, Grafana, Node Exporter, cAdvisor |
| **CI/CD** | GitHub Actions, GitHub Container Registry (GHCR) |

---

## 3. Directory Structure

```text
logistics-platform/
├── backend/                      # NestJS API Server, Report Worker & Prisma schema/migrations
│   ├── prisma/                   # schema.prisma, migrations/, seed.ts
│   ├── scripts/                  # Anti-negative stock concurrency test script
│   ├── src/
│   │   ├── auth/                 # JWT auth, RBAC & branch-scope guards
│   │   ├── branches/             # Warehouse branch management
│   │   ├── delivery-orders/      # Delivery orders & inventory State Machine
│   │   ├── health/               # GET /api/v1/health (DB, Redis, RabbitMQ)
│   │   ├── inventory/            # Batches, FEFO import/export/adjust & stock ledger
│   │   ├── metrics/              # Prometheus metrics (GET /metrics)
│   │   ├── products/             # Product (SKU) management
│   │   ├── rabbitmq/             # RabbitMQ Producer/Consumer
│   │   ├── realtime/             # Socket.IO Gateway & Redis Pub/Sub bridge
│   │   ├── reports/              # Report API, Worker & XLSX/PDF generators
│   │   └── users/                # User account management (ADMIN)
│   └── Dockerfile                # Multi-stage: runtime & migrator
├── frontend/                     # React + Vite + TypeScript + Tailwind SPA
│   ├── src/
│   │   ├── api/                  # HTTP client (automatic token refresh) & API modules
│   │   ├── components/           # Feature-scoped UI components
│   │   ├── contexts/             # AuthContext, RealtimeContext, ToastContext
│   │   ├── layouts/              # AppLayout (Sidebar, Header)
│   │   ├── pages/                # Login, Dashboard, Inventory, DeliveryOrders, Products, Branches, Reports, Users
│   │   └── routes/               # AppRouter & role-based ProtectedRoute
│   └── Dockerfile                # Multi-stage: Vite build → Nginx runtime
├── infra/
│   ├── monitoring/               # Prometheus config, Grafana provisioning, RabbitMQ plugin
│   ├── nginx/                    # Production reverse proxy (HTTP + WebSocket)
│   ├── scripts/                  # deploy.sh & rollback.sh
│   └── README.md                 # Detailed CI/CD, secrets & operations guide
├── docs/
│   ├── spec.md                   # Fixed scope & technology stack
│   ├── plan.md                   # Architecture, DB schema, API design & 16-task roadmap
│   └── phase1-e2e.md             # Phase 1 dev runbook & E2E verification report
├── .github/workflows/            # ci.yml, cd.yml, rollback.yml
├── docker-compose.yml            # Local dev infra (Postgres, Redis, RabbitMQ queue profile)
├── docker-compose.prod.yml       # Full production stack behind Nginx
├── docker-compose.monitoring.yml # Prometheus + Grafana + Exporters monitoring stack
└── .env.prod.example             # Production environment variable template
```

---

## 4. Running in Development

### Prerequisites

- **Node.js** `>= 22` and **npm**
- **Docker** and **Docker Compose** plugin

### Step 1: Start PostgreSQL, Redis, and RabbitMQ

```bash
# Start full dev infrastructure (including RabbitMQ for background report exports)
docker compose -f docker-compose.yml --profile queue up -d postgres redis rabbitmq
```

*(If you do not need background report exports yet, you can start only `docker compose -f docker-compose.yml up -d postgres redis`.)*

### Step 2: Configure Environment Variables

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

Update the secret values in `backend/.env` before starting:
- `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` (at least 32 characters)
- `SEED_DEFAULT_PASSWORD` (password used for seeded sample accounts)
- `RABBITMQ_URL` matching the credentials configured in `docker-compose.yml`

### Step 3: Install Dependencies, Run Migrations & Seed Sample Data

```bash
cd backend
npm install
npx prisma generate
npx prisma migrate deploy
npx prisma db seed
```

The seed script (`backend/prisma/seed.ts`) creates 2 branches (`WH-HN-01`, `WH-HCM-01`), 8 products, 14 sample batches, and 5 accounts (using `SEED_DEFAULT_PASSWORD` from `backend/.env`):

| Email | Role | Branch |
| :--- | :--- | :--- |
| `admin@logistics.local` | `ADMIN` | System-wide |
| `manager.hn@logistics.local` | `WAREHOUSE_MANAGER` | `WH-HN-01` (Hanoi) |
| `dispatcher.hn@logistics.local` | `DISPATCHER` | `WH-HN-01` (Hanoi) |
| `manager.hcm@logistics.local` | `WAREHOUSE_MANAGER` | `WH-HCM-01` (Ho Chi Minh City) |
| `dispatcher.hcm@logistics.local` | `DISPATCHER` | `WH-HCM-01` (Ho Chi Minh City) |

### Step 4: Start Backend API, Report Worker, and Frontend

Open 3 separate terminals:

```bash
# Terminal 1 — Backend API (http://localhost:3000/api/v1)
cd backend && npm run start:dev

# Terminal 2 — Backend Report Worker (RabbitMQ consumer)
cd backend && npm run start:worker:dev

# Terminal 3 — Frontend Vite Dev Server (http://localhost:5173)
cd frontend && npm install && npm run dev
```

*(Alternatively, set `REPORT_WORKER_ENABLED=true` in `backend/.env` to run the worker embedded inside the API process in development.)*

### Step 5: Verify Services

- **Web App**: `http://localhost:5173`
- **API Health Check**: `http://localhost:3000/api/v1/health` (returns `200 OK` with `database`, `redis`, and `rabbitmq` all `up`)
- **Prometheus Metrics**: `http://localhost:3000/metrics`
- **RabbitMQ Management UI** *(dev)*: `http://localhost:15672`

---

## 5. Testing & Building

```bash
# Backend: validate schema, typecheck, build, and run all unit tests
cd backend
npx prisma validate
npx tsc --noEmit
npm run build
npm test

# Backend: run anti-negative stock concurrency test against real PostgreSQL
npx ts-node scripts/test-inventory-concurrency.ts

# Frontend: typecheck and production build
cd ../frontend
npm run typecheck
npm run build
```

---

## 6. Production Deployment & Monitoring

### 6.1. Prepare Environment File

```bash
cp .env.prod.example .env.prod
```

Replace all placeholder passwords and secrets in `.env.prod` (`POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `RABBITMQ_DEFAULT_PASS`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `GRAFANA_ADMIN_PASSWORD`) with strong, URI-safe values (alphanumeric, `-`, `_`).

### 6.2. Start the Production Stack (Nginx Reverse Proxy Only)

```bash
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build
```

Once all containers are `healthy`:
- The Web App, REST API (`/api/v1`), and WebSocket (`/socket.io`) are served under a single entry point at `http://localhost:${APP_HTTP_PORT:-80}`.
- PostgreSQL, Redis, RabbitMQ, Backend API, and Worker run strictly inside the isolated `internal_net` network without exposing host ports.
- Quick health check: `curl http://localhost:${APP_HTTP_PORT:-80}/api/v1/health`.

> **First-time database bootstrap:** The `migrate` service automatically runs `prisma migrate deploy` on startup but does not run seeding. To create the initial `ADMIN` account and seed data on an empty database, run `npx prisma db seed` (with `DATABASE_URL` and `SEED_DEFAULT_PASSWORD` pointing to the target DB) or provision an administrator account following your operational procedure.

### 6.3. Enable the Monitoring Stack (Prometheus, Grafana, Node Exporter, cAdvisor)

```bash
docker compose --env-file .env.prod \
  -f docker-compose.prod.yml \
  -f docker-compose.monitoring.yml \
  up -d
```

- **Grafana**: `http://127.0.0.1:${GRAFANA_PORT:-3001}` (bound to loopback `127.0.0.1` only; sign in with `GRAFANA_ADMIN_USER` / `GRAFANA_ADMIN_PASSWORD`).
- The **"Logistics Platform - Operations & Monitoring"** dashboard is provisioned automatically with panels for:
  - API Request Rate, HTTP 4xx/5xx Error Rate, Latency (p50/p95/p99), Node.js Memory & Event Loop Lag.
  - RabbitMQ `report.export.queue` Backlog (Ready / Unacked / Consumers / Publish & Ack rates).
  - Container CPU / Memory (% Limit) per service (cAdvisor) and Host CPU / RAM / Disk (Node Exporter).

---

## 7. CI/CD & Rollback

Three GitHub Actions workflows are preconfigured in `.github/workflows/`:

- **`ci.yml`**: Runs on push/PR to `main` — validates Prisma schema, runs Backend/Frontend typecheck, build, and unit tests, validates Docker Compose files, checks shell script syntax, and runs Docker image smoke builds.
- **`cd.yml`**: Runs on push to `main`, release tags `v*.*.*`, or manual dispatch — builds and pushes 3 images (`logistics-backend`, `logistics-migrator`, `logistics-frontend`) to GHCR and deploys automatically over SSH using `infra/scripts/deploy.sh`.
- **`rollback.yml`**: Manual `workflow_dispatch` taking the target `image_tag` — verifies the image exists in GHCR and quickly switches application containers via `infra/scripts/rollback.sh` (without deleting volumes or re-running migrations).

See [`infra/README.md`](infra/README.md) for full details on GitHub Secrets, VPS setup, and CLI usage.

---

## 8. References

- [`docs/spec.md`](docs/spec.md) — Project objectives, fixed scope, and tech stack.
- [`docs/plan.md`](docs/plan.md) — Detailed architecture, database schema design, API specification, and 16-task roadmap.
- [`docs/phase1-e2e.md`](docs/phase1-e2e.md) — Full Phase 1 dev runbook and E2E test results.
- [`infra/README.md`](infra/README.md) — Infrastructure, GHCR, CI/CD, deployment, and rollback guide.
