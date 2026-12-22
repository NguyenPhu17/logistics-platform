# Nền tảng Quản lý Kho Vận Đa chi nhánh & Giao hàng Real-time

Hệ thống web quản lý kho vận đa chi nhánh theo dõi nhập–xuất–tồn theo từng lô hàng & hạn sử dụng (**FEFO — First Expired, First Out**), điều phối đơn giao hàng theo **State Machine** cập nhật **real-time**, xuất báo cáo **Excel/PDF** dung lượng lớn chạy nền qua **RabbitMQ**, đi kèm hạ tầng **Docker Production**, **Monitoring (Prometheus + Grafana)** và **CI/CD GitHub Actions**.

---

## Mục lục

- [1. Tính năng chính](#1-tính-năng-chính)
- [2. Kiến trúc & Công nghệ](#2-kiến-trúc--công-nghệ)
- [3. Cấu trúc thư mục](#3-cấu-trúc-thư-mục)
- [4. Khởi chạy môi trường Development](#4-khởi-chạy-môi-trường-development)
- [5. Kiểm thử & Build](#5-kiểm-thử--build)
- [6. Triển khai Production & Monitoring](#6-triển-khai-production--monitoring)
- [7. CI/CD & Rollback](#7-cicd--rollback)
- [8. Tài liệu tham khảo](#8-tài-liệu-tham-khảo)

---

## 1. Tính năng chính

- **Xác thực & Phân quyền (JWT + RBAC + Branch Scoping)**:
  - Hỗ trợ 3 vai trò: `ADMIN`, `WAREHOUSE_MANAGER`, `DISPATCHER`.
  - Cơ chế Access Token + Refresh Token rotation, thu hồi phiên khi logout qua Redis blacklist.
  - Tự động cô lập dữ liệu theo `branch_id` cho các tài khoản không phải `ADMIN`.
- **Quản lý Danh mục & Lô hàng**:
  - Quản lý Chi nhánh kho (`branches`), Sản phẩm theo `sku` (`products`) và Lô hàng (`product_batches`) kèm ngày sản xuất, hạn sử dụng, tồn thực tế (`quantity_on_hand`) và tồn đang giữ chỗ (`quantity_reserved`).
  - Cảnh báo sản phẩm dưới ngưỡng `min_stock_threshold` và lô sắp hết hạn.
- **Nhập – Xuất – Điều chỉnh tồn kho chống âm kho**:
  - Xuất kho theo lô chỉ định hoặc tự động phân bổ **FEFO**.
  - Toàn bộ thao tác thay đổi tồn kho chạy trong PostgreSQL transaction với khóa hàng `SELECT ... ORDER BY id ASC FOR UPDATE` (chống race condition & deadlock), kết hợp ràng buộc `CHECK` ở tầng DB và sổ cái bất biến `stock_movements`.
  - Tổng hợp tồn kho qua SQL View `v_branch_product_inventory` kết hợp Redis cache & tự động invalidation.
- **Đơn giao hàng & Cập nhật Real-time (Socket.IO)**:
  - Vòng đời State Machine chặt chẽ: `PENDING → PICKING → SHIPPING → DELIVERED / FAILED` (từ chối chuyển trạng thái không hợp lệ bằng HTTP `409 Conflict`).
  - Giữ chỗ tồn kho khi tạo đơn (`PENDING`), trừ kho thực tế khi xuất giao (`PICKING → SHIPPING`), giải phóng giữ chỗ hoặc hoàn tồn khi thất bại (`FAILED`).
  - Lưu lịch sử chuyển trạng thái (`delivery_status_histories`) và đẩy sự kiện real-time (`delivery.created`, `delivery.status_updated`, `inventory.updated`, `report.status_updated`) qua Socket.IO namespace `/realtime` phân room theo chi nhánh và người dùng.
- **Xuất báo cáo nền (RabbitMQ Worker)**:
  - Hỗ trợ 4 loại báo cáo (`INVENTORY_SUMMARY`, `STOCK_MOVEMENTS`, `DELIVERY_ORDERS`, `EXPIRING_BATCHES`) định dạng `.xlsx` (ExcelJS) và `.pdf` (PDFKit).
  - API `POST /api/v1/reports` trả `202 Accepted` ngay lập tức; worker độc lập đọc dữ liệu theo batch, ghi file và gửi thông báo hoàn tất qua Redis Pub/Sub → Socket.IO.
- **Hạ tầng, Giám sát & CI/CD (Phase 2)**:
  - Multi-stage Dockerfiles cho Backend API, Backend Worker, Prisma Migrator và Frontend SPA.
  - Cô lập mạng Docker (`public_net` chỉ mở Nginx cổng HTTP, `internal_net` cho API/Worker/PostgreSQL/Redis/RabbitMQ).
  - Stack giám sát Prometheus, Grafana (dashboard provisioned sẵn), Node Exporter và cAdvisor; API expose `/metrics` nội bộ.
  - GitHub Actions cho CI, CD (build/push GHCR + deploy SSH) và Rollback theo image tag.

---

## 2. Kiến trúc & Công nghệ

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

| Thành phần | Công nghệ |
| :--- | :--- |
| **Frontend** | React 19, Vite, TypeScript, Tailwind CSS, React Router, Axios, Socket.IO Client |
| **Backend** | NestJS 11 (TypeScript), Prisma ORM, ExcelJS, PDFKit, `prom-client`, Socket.IO |
| **Database** | PostgreSQL 16 |
| **Cache & Pub/Sub** | Redis 7 (`ioredis`) |
| **Message Broker** | RabbitMQ 3.13 (`amqplib`) |
| **Reverse Proxy & Container** | Nginx 1.27, Docker, Docker Compose |
| **Monitoring** | Prometheus, Grafana, Node Exporter, cAdvisor |
| **CI/CD** | GitHub Actions, GitHub Container Registry (GHCR) |

---

## 3. Cấu trúc thư mục

```text
logistics-platform/
├── backend/                     # NestJS API Server, Report Worker & Prisma schema/migrations
│   ├── prisma/                  # schema.prisma, migrations/, seed.ts
│   ├── scripts/                 # Script kiểm thử concurrency chống âm kho
│   ├── src/
│   │   ├── auth/                # JWT auth, RBAC & branch-scope guards
│   │   ├── branches/            # Quản lý chi nhánh kho
│   │   ├── delivery-orders/     # Đơn giao hàng & State Machine tồn kho
│   │   ├── health/              # GET /api/v1/health (DB, Redis, RabbitMQ)
│   │   ├── inventory/           # Lô hàng, nhập/xuất/điều chỉnh FEFO & sổ cái
│   │   ├── metrics/             # Prometheus metrics (GET /metrics)
│   │   ├── products/            # Quản lý sản phẩm (SKU)
│   │   ├── rabbitmq/            # Producer/Consumer RabbitMQ
│   │   ├── realtime/            # Socket.IO Gateway & Redis Pub/Sub bridge
│   │   ├── reports/             # Report API, Worker & XLSX/PDF generators
│   │   └── users/               # Quản lý tài khoản (ADMIN)
│   └── Dockerfile               # Multi-stage: runtime & migrator
├── frontend/                    # React + Vite + TypeScript + Tailwind SPA
│   ├── src/
│   │   ├── api/                 # HTTP client (tự động refresh token) & API modules
│   │   ├── components/          # UI components theo phân hệ
│   │   ├── contexts/            # AuthContext, RealtimeContext, ToastContext
│   │   ├── layouts/             # AppLayout (Sidebar, Header)
│   │   ├── pages/               # Login, Dashboard, Inventory, DeliveryOrders, Products, Branches, Reports, Users
│   │   └── routes/              # AppRouter & ProtectedRoute theo role
│   └── Dockerfile               # Multi-stage: Vite build → Nginx runtime
├── infra/
│   ├── monitoring/              # Cấu hình Prometheus, Grafana provisioning, RabbitMQ plugin
│   ├── nginx/                   # Reverse proxy production (HTTP + WebSocket)
│   ├── scripts/                 # deploy.sh & rollback.sh
│   └── README.md                # Hướng dẫn chi tiết CI/CD, secrets & vận hành
├── docs/
│   ├── spec.md                  # Phạm vi & công nghệ cố định
│   ├── plan.md                  # Thiết kế kiến trúc, DB schema, API & lộ trình 16 tasks
│   └── phase1-e2e.md            # Hướng dẫn chạy & báo cáo E2E Phase 1
├── .github/workflows/           # ci.yml, cd.yml, rollback.yml
├── docker-compose.yml           # Hạ tầng dev local (Postgres, Redis, RabbitMQ profile queue)
├── docker-compose.prod.yml      # Stack production đầy đủ sau Nginx
├── docker-compose.monitoring.yml# Stack giám sát Prometheus + Grafana + Exporters
└── .env.prod.example            # Mẫu biến môi trường cho Production
```

---

## 4. Khởi chạy môi trường Development

### Yêu cầu hệ thống

- **Node.js** `>= 22` và **npm**
- **Docker** và **Docker Compose** plugin

### Bước 1: Khởi động PostgreSQL, Redis và RabbitMQ

```bash
# Khởi động đầy đủ hạ tầng dev (bao gồm RabbitMQ cho xuất báo cáo nền)
docker compose -f docker-compose.yml --profile queue up -d postgres redis rabbitmq
```

*(Nếu chưa cần chạy xuất báo cáo nền, có thể chỉ chạy `docker compose -f docker-compose.yml up -d postgres redis`.)*

### Bước 2: Cấu hình biến môi trường

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

Cập nhật các giá trị bí mật trong `backend/.env` trước khi chạy:
- `JWT_ACCESS_SECRET` và `JWT_REFRESH_SECRET` (tối thiểu 32 ký tự)
- `SEED_DEFAULT_PASSWORD` (mật khẩu dùng cho các tài khoản mẫu khi chạy seed)
- `RABBITMQ_URL` khớp với thông tin cấu hình trong `docker-compose.yml`

### Bước 3: Cài đặt thư viện, chạy Migration & Seed dữ liệu

```bash
cd backend
npm install
npx prisma generate
npx prisma migrate deploy
npx prisma db seed
```

Script seed (`backend/prisma/seed.ts`) tạo sẵn 2 chi nhánh (`WH-HN-01`, `WH-HCM-01`), 8 sản phẩm, 14 lô hàng mẫu và 5 tài khoản (mật khẩu lấy từ biến `SEED_DEFAULT_PASSWORD` trong `backend/.env`):

| Email | Vai trò | Chi nhánh |
| :--- | :--- | :--- |
| `admin@logistics.local` | `ADMIN` | Toàn hệ thống |
| `manager.hn@logistics.local` | `WAREHOUSE_MANAGER` | `WH-HN-01` (Hà Nội) |
| `dispatcher.hn@logistics.local` | `DISPATCHER` | `WH-HN-01` (Hà Nội) |
| `manager.hcm@logistics.local` | `WAREHOUSE_MANAGER` | `WH-HCM-01` (TP. HCM) |
| `dispatcher.hcm@logistics.local` | `DISPATCHER` | `WH-HCM-01` (TP. HCM) |

### Bước 4: Khởi động Backend API, Report Worker và Frontend

Mở 3 terminal riêng biệt:

```bash
# Terminal 1 — Backend API (http://localhost:3000/api/v1)
cd backend && npm run start:dev

# Terminal 2 — Backend Report Worker (consumer RabbitMQ)
cd backend && npm run start:worker:dev

# Terminal 3 — Frontend Vite Dev Server (http://localhost:5173)
cd frontend && npm install && npm run dev
```

*(Hoặc bật `REPORT_WORKER_ENABLED=true` trong `backend/.env` để chạy worker nhúng chung tiến trình API ở môi trường dev.)*

### Bước 5: Kiểm tra hoạt động

- **Web App**: `http://localhost:5173`
- **API Health Check**: `http://localhost:3000/api/v1/health` (trả `200 OK` với `database`, `redis`, `rabbitmq` đều `up`)
- **Prometheus Metrics**: `http://localhost:3000/metrics`
- **RabbitMQ Management UI** *(dev)*: `http://localhost:15672`

---

## 5. Kiểm thử & Build

```bash
# Backend: validate schema, typecheck, build và chạy toàn bộ unit test
cd backend
npx prisma validate
npx tsc --noEmit
npm run build
npm test

# Backend: kiểm thử concurrency chống âm kho trên PostgreSQL thực
npx ts-node scripts/test-inventory-concurrency.ts

# Frontend: typecheck và build production
cd ../frontend
npm run typecheck
npm run build
```

---

## 6. Triển khai Production & Monitoring

### 6.1. Chuẩn bị file môi trường

```bash
cp .env.prod.example .env.prod
```

Thay toàn bộ mật khẩu và secret mẫu trong `.env.prod` (`POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `RABBITMQ_DEFAULT_PASS`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `GRAFANA_ADMIN_PASSWORD`) bằng giá trị mạnh, an toàn cho URI (chỉ dùng chữ, số, `-`, `_`).

### 6.2. Khởi chạy stack Production (chỉ mở Nginx Reverse Proxy)

```bash
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build
```

Sau khi các container `healthy`:
- Ứng dụng Web, REST API (`/api/v1`) và WebSocket (`/socket.io`) phục vụ thống nhất tại `http://localhost:${APP_HTTP_PORT:-80}`.
- PostgreSQL, Redis, RabbitMQ, Backend API và Worker nằm hoàn toàn trong mạng cô lập `internal_net` và không expose port ra ngoài host.
- Kiểm tra nhanh: `curl http://localhost:${APP_HTTP_PORT:-80}/api/v1/health`.

> **Khởi tạo dữ liệu lần đầu trên DB trống:** Service `migrate` tự động chạy `prisma migrate deploy` khi khởi động nhưng không tự chạy seed. Để tạo tài khoản `ADMIN` và dữ liệu khởi tạo ban đầu, chạy `npx prisma db seed` (với `DATABASE_URL` và `SEED_DEFAULT_PASSWORD` trỏ vào DB mục tiêu) hoặc thêm tài khoản quản trị trực tiếp theo quy trình vận hành.

### 6.3. Bật Monitoring Stack (Prometheus, Grafana, Node Exporter, cAdvisor)

```bash
docker compose --env-file .env.prod \
  -f docker-compose.prod.yml \
  -f docker-compose.monitoring.yml \
  up -d
```

- **Grafana**: `http://127.0.0.1:${GRAFANA_PORT:-3001}` (chỉ bind trên loopback `127.0.0.1`, đăng nhập bằng `GRAFANA_ADMIN_USER` / `GRAFANA_ADMIN_PASSWORD`).
- Dashboard **"Logistics Platform - Operations & Monitoring"** được provision tự động với các biểu đồ:
  - API Request Rate, HTTP 4xx/5xx Error Rate, Latency (p50/p95/p99), Node.js Memory & Event Loop Lag.
  - RabbitMQ `report.export.queue` Backlog (Ready / Unacked / Consumers / Publish & Ack rates).
  - Container CPU / Memory (% Limit) theo service (cAdvisor) và Host CPU / RAM / Disk (Node Exporter).

---

## 7. CI/CD & Rollback

Dự án cấu hình sẵn 3 GitHub Actions workflow trong `.github/workflows/`:

- **`ci.yml`**: Chạy trên push/PR vào `main` — kiểm tra Prisma, typecheck, build, unit test Backend/Frontend, validate Docker Compose, kiểm tra cú pháp shell scripts và smoke-build Docker images.
- **`cd.yml`**: Chạy khi push lên `main`, tạo release tag `v*.*.*` hoặc kích hoạt thủ công — build & push 3 images (`logistics-backend`, `logistics-migrator`, `logistics-frontend`) lên GHCR và triển khai tự động qua SSH bằng `infra/scripts/deploy.sh`.
- **`rollback.yml`**: Chạy thủ công (`workflow_dispatch`) với `image_tag` cần khôi phục — kiểm tra image tồn tại trên GHCR và chuyển đổi nhanh container ứng dụng bằng `infra/scripts/rollback.sh` (không xóa volume, không chạy lại migration).

Xem hướng dẫn cấu hình GitHub Secrets, server VPS và thao tác CLI chi tiết tại [`infra/README.md`](infra/README.md).

---

## 8. Tài liệu tham khảo

- [`docs/spec.md`](docs/spec.md) — Mục tiêu, phạm vi và công nghệ cố định của dự án.
- [`docs/plan.md`](docs/plan.md) — Kiến trúc chi tiết, thiết kế database schema, danh sách API và lộ trình 16 tasks.
- [`docs/phase1-e2e.md`](docs/phase1-e2e.md) — Hướng dẫn chạy dev đầy đủ và kết quả kiểm thử E2E Phase 1.
- [`infra/README.md`](infra/README.md) — Hướng dẫn hạ tầng, GHCR, CI/CD, deploy và rollback.
