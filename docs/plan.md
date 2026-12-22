# Implementation Plan — Multi-Branch Warehouse Management & Real-Time Delivery Platform

This document adheres strictly to the fixed scope and technology stack in `docs/spec.md` and the working rules in `AGENTS.md`.

---

## 1. Overall Architecture & Technical Decisions

- **Frontend (`/frontend`)**: React + Vite + TypeScript + Tailwind CSS, communicating with REST APIs and Socket.IO.
- **Backend (`/backend`)**: NestJS (TypeScript), consisting of:
  - **API Server**: Handles REST APIs, JWT/RBAC authentication, inventory operations, delivery order state machine, and the WebSocket Gateway (Socket.IO).
  - **Report Worker**: Consumes jobs from RabbitMQ to generate large Excel/PDF reports without blocking HTTP requests.
- **Database**: PostgreSQL 16 (using **Prisma** for clear schema/migration management and support for `$transaction` + raw SQL `SELECT ... FOR UPDATE`).
- **Cache**: Redis 7 (caches branch-level inventory summaries with invalidation on import/export/adjustment; stores refresh token state and logout blacklist).
- **Message Broker**: RabbitMQ 3.13 (background report export queue `report.export.queue`).
- **Real-time**: Socket.IO (namespace `/realtime`, rooms scoped by branch `branch:{branchId}` and user `user:{userId}`).

---

## 2. PostgreSQL Database Schema Design

### 2.1. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    branches ||--o{ users : "has staff"
    branches ||--o{ product_batches : "stores"
    products ||--o{ product_batches : "grouped into"
    branches ||--o{ stock_movements : "records"
    products ||--o{ stock_movements : "tracks"
    product_batches ||--o{ stock_movements : "ledger of"
    users ||--o{ stock_movements : "performed by"

    branches ||--o{ delivery_orders : "dispatches"
    users ||--o{ delivery_orders : "created_by / assigned_to"
    delivery_orders ||--|{ delivery_order_items : "contains"
    products ||--o{ delivery_order_items : "ordered product"
    product_batches ||--o{ delivery_order_items : "allocated batch"
    delivery_orders ||--|{ delivery_status_histories : "tracks transitions"
    users ||--o{ delivery_status_histories : "changed by"

    users ||--o{ report_jobs : "requests"
```

### 2.2. Core Relational Design Principles

- **Branches (`branches`) – Products (`products`) – Batches (`product_batches`)**:
  - `products` is a system-wide shared product catalog (uniquely identified by `sku`).
  - `product_batches` is the intersection entity of `branch_id` + `product_id` + `batch_number`, directly storing import timestamp (`imported_at`), expiration date (`expired_at`), on-hand stock (`quantity_on_hand`), and stock reserved for orders (`quantity_reserved`).
  - **`product_batches` is the Single Source of Truth** for current inventory. Total stock per `(branch_id, product_id)` is derived from `product_batches` (via the SQL view `v_branch_product_inventory` combined with Redis cache) to avoid synchronization drift between tables.
- **Batches (`product_batches`) – Stock Ledger (`stock_movements`)**:
  - Every change to actual on-hand stock (import, export, return, inventory adjustment) must append an immutable record to `stock_movements` with `balance_before`, `balance_after`, and `reference_id`.
- **Delivery Orders (`delivery_orders`) – Order Items (`delivery_order_items`) – Status History (`delivery_status_histories`)**:
  - Each order belongs to exactly one dispatching branch (`branch_id`).
  - Each `delivery_order_items` row references a specific `batch_id` (selected by the user or automatically allocated via **FEFO — First Expired, First Out**).
  - Every order status transition appends a new row to `delivery_status_histories` (`from_status`, `to_status`, `changed_by`, `note`, `created_at`).

### 2.3. ENUM Types

| Enum | Values |
| :--- | :--- |
| `user_role` | `ADMIN`, `WAREHOUSE_MANAGER`, `DISPATCHER` |
| `stock_movement_type` | `IMPORT`, `EXPORT`, `RETURN`, `ADJUSTMENT` |
| `delivery_status` | `PENDING`, `PICKING`, `SHIPPING`, `DELIVERED`, `FAILED` |
| `report_type` | `INVENTORY_SUMMARY`, `STOCK_MOVEMENTS`, `DELIVERY_ORDERS`, `EXPIRING_BATCHES` |
| `report_format` | `XLSX`, `PDF` |
| `report_status` | `PENDING`, `PROCESSING`, `COMPLETED`, `FAILED` |

### 2.4. Table Specifications

#### 1) `branches` (Warehouse Branches)
| Column | Data Type | Constraints & Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK, default `gen_random_uuid()` |
| `code` | `VARCHAR(32)` | UNIQUE, NOT NULL (e.g., `WH-HN-01`) |
| `name` | `VARCHAR(150)` | NOT NULL |
| `address` | `TEXT` | NOT NULL |
| `phone` | `VARCHAR(20)` | NULLABLE |
| `is_active` | `BOOLEAN` | NOT NULL, DEFAULT `true` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |

#### 2) `users` (Users & Roles)
| Column | Data Type | Constraints & Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `email` | `VARCHAR(255)` | UNIQUE, NOT NULL |
| `password_hash` | `VARCHAR(255)` | NOT NULL (bcrypt/argon2) |
| `full_name` | `VARCHAR(150)` | NOT NULL |
| `role` | `user_role` | NOT NULL |
| `branch_id` | `UUID` | FK → `branches(id)`, NULLABLE (`ADMIN` may be NULL for system-wide management; all other roles must be assigned to a branch) |
| `is_active` | `BOOLEAN` | NOT NULL, DEFAULT `true` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |

- **Index**: `(branch_id, role)`.

#### 3) `products` (Products)
| Column | Data Type | Constraints & Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `sku` | `VARCHAR(64)` | UNIQUE, NOT NULL |
| `name` | `VARCHAR(200)` | NOT NULL |
| `description` | `TEXT` | NULLABLE |
| `unit` | `VARCHAR(32)` | NOT NULL (e.g., `box`, `carton`, `piece`, `kg`) |
| `min_stock_threshold` | `INTEGER` | NOT NULL, DEFAULT `0`, `CHECK (min_stock_threshold >= 0)` |
| `is_active` | `BOOLEAN` | NOT NULL, DEFAULT `true` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |

#### 4) `product_batches` (Product Batches & Batch-Level Stock)
| Column | Data Type | Constraints & Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `branch_id` | `UUID` | NOT NULL, FK → `branches(id)` |
| `product_id` | `UUID` | NOT NULL, FK → `products(id)` |
| `batch_number` | `VARCHAR(64)` | NOT NULL (e.g., `LOT-202612-001`) |
| `imported_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |
| `manufactured_at` | `DATE` | NULLABLE |
| `expired_at` | `DATE` | NOT NULL |
| `initial_quantity` | `INTEGER` | NOT NULL, `CHECK (initial_quantity > 0)` |
| `quantity_on_hand` | `INTEGER` | NOT NULL, `CHECK (quantity_on_hand >= 0)` |
| `quantity_reserved` | `INTEGER` | NOT NULL, DEFAULT `0`, `CHECK (quantity_reserved >= 0)` |
| `version` | `INTEGER` | NOT NULL, DEFAULT `1` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |

- **DB-level Anti-Negative Stock Constraints**:
  - `CHECK (quantity_on_hand >= 0)`
  - `CHECK (quantity_reserved >= 0)`
  - `CHECK (quantity_reserved <= quantity_on_hand)`
  - `UNIQUE (branch_id, product_id, batch_number)`
- **Indexes**:
  - `(branch_id, product_id, expired_at ASC)` — optimizes FEFO allocation and branch stock queries.
  - `(expired_at)` `WHERE quantity_on_hand > 0` — optimizes expiring batch alerts.

#### 5) View `v_branch_product_inventory` (Aggregated Stock by Branch × Product)
```sql
CREATE VIEW v_branch_product_inventory AS
SELECT
  b.branch_id,
  b.product_id,
  SUM(b.quantity_on_hand) AS total_on_hand,
  SUM(b.quantity_reserved) AS total_reserved,
  SUM(b.quantity_on_hand - b.quantity_reserved) AS total_available,
  MIN(b.expired_at) FILTER (WHERE b.quantity_on_hand > 0) AS nearest_expired_at,
  COUNT(*) FILTER (WHERE b.quantity_on_hand > 0) AS active_batch_count
FROM product_batches b
GROUP BY b.branch_id, b.product_id;
```

#### 6) `stock_movements` (Stock Movement Ledger: Import / Export / Return / Adjustment)
| Column | Data Type | Constraints & Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `branch_id` | `UUID` | NOT NULL, FK → `branches(id)` |
| `product_id` | `UUID` | NOT NULL, FK → `products(id)` |
| `batch_id` | `UUID` | NOT NULL, FK → `product_batches(id)` |
| `type` | `stock_movement_type` | NOT NULL (`IMPORT`, `EXPORT`, `RETURN`, `ADJUSTMENT`) |
| `quantity_delta` | `INTEGER` | NOT NULL, `CHECK (quantity_delta <> 0)` |
| `balance_before` | `INTEGER` | NOT NULL, `CHECK (balance_before >= 0)` |
| `balance_after` | `INTEGER` | NOT NULL, `CHECK (balance_after >= 0)` |
| `reference_type` | `VARCHAR(32)` | NULLABLE (`DELIVERY_ORDER`, `MANUAL`) |
| `reference_id` | `UUID` | NULLABLE (delivery order ID if applicable) |
| `note` | `TEXT` | NULLABLE |
| `created_by` | `UUID` | NOT NULL, FK → `users(id)` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |

- **Indexes**: `(branch_id, created_at DESC)`, `(batch_id, created_at DESC)`, `(reference_type, reference_id)`.

#### 7) `delivery_orders` (Delivery Orders)
| Column | Data Type | Constraints & Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `order_code` | `VARCHAR(32)` | UNIQUE, NOT NULL (e.g., `DO-20261219-0001`) |
| `branch_id` | `UUID` | NOT NULL, FK → `branches(id)` |
| `status` | `delivery_status` | NOT NULL, DEFAULT `'PENDING'` |
| `recipient_name` | `VARCHAR(150)` | NOT NULL |
| `recipient_phone` | `VARCHAR(20)` | NOT NULL |
| `delivery_address` | `TEXT` | NOT NULL |
| `note` | `TEXT` | NULLABLE |
| `assigned_to` | `UUID` | NULLABLE, FK → `users(id)` |
| `created_by` | `UUID` | NOT NULL, FK → `users(id)` |
| `failed_reason` | `TEXT` | NULLABLE |
| `version` | `INTEGER` | NOT NULL, DEFAULT `1` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |

- **Indexes**: `(branch_id, status, created_at DESC)`, `(assigned_to, status)`.

#### 8) `delivery_order_items` (Order Line Items & Allocated Batches)
| Column | Data Type | Constraints & Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `delivery_order_id` | `UUID` | NOT NULL, FK → `delivery_orders(id)` ON DELETE CASCADE |
| `product_id` | `UUID` | NOT NULL, FK → `products(id)` |
| `batch_id` | `UUID` | NOT NULL, FK → `product_batches(id)` |
| `quantity` | `INTEGER` | NOT NULL, `CHECK (quantity > 0)` |

- **Constraints**: `UNIQUE (delivery_order_id, batch_id)`.
- **Indexes**: `(delivery_order_id)`, `(batch_id)`.

#### 9) `delivery_status_histories` (Delivery Order Status History)
| Column | Data Type | Constraints & Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `delivery_order_id` | `UUID` | NOT NULL, FK → `delivery_orders(id)` ON DELETE CASCADE |
| `from_status` | `delivery_status` | NULLABLE (`NULL` when order is created in `PENDING`) |
| `to_status` | `delivery_status` | NOT NULL |
| `changed_by` | `UUID` | NOT NULL, FK → `users(id)` |
| `note` | `TEXT` | NULLABLE |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |

- **Index**: `(delivery_order_id, created_at ASC)`.

#### 10) `report_jobs` (Background Report Export Jobs)
| Column | Data Type | Constraints & Notes |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `type` | `report_type` | NOT NULL |
| `format` | `report_format` | NOT NULL (`XLSX`, `PDF`) |
| `status` | `report_status` | NOT NULL, DEFAULT `'PENDING'` |
| `filters` | `JSONB` | NOT NULL, DEFAULT `'{}'` |
| `file_path` | `TEXT` | NULLABLE |
| `file_name` | `VARCHAR(255)` | NULLABLE |
| `total_rows` | `INTEGER` | NULLABLE |
| `error_message` | `TEXT` | NULLABLE |
| `requested_by` | `UUID` | NOT NULL, FK → `users(id)` |
| `started_at` | `TIMESTAMPTZ` | NULLABLE |
| `completed_at` | `TIMESTAMPTZ` | NULLABLE |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |

- **Indexes**: `(requested_by, created_at DESC)`, `(status)`.

---

### 2.5. Transaction, Anti-Negative Stock Locking & Delivery State Machine

1. **Anti-Negative Stock & Deadlock Prevention**:
   - All stock deductions (`EXPORT`), negative adjustments (`ADJUSTMENT`), reservations (`reserve`), and restocks (`RETURN`) must execute inside a `BEGIN ... COMMIT` transaction.
   - Before checking or updating stock across one or more batches, rows must be locked in ascending `id` order:
     ```sql
     SELECT id, quantity_on_hand, quantity_reserved
     FROM product_batches
     WHERE id = ANY($1::uuid[])
     ORDER BY id ASC
     FOR UPDATE;
     ```
   - Ordering by `id ASC` guarantees every transaction acquires multi-batch locks in a consistent order, eliminating deadlock risks.
   - The DB constraint `CHECK (quantity_on_hand >= 0 AND quantity_reserved >= 0 AND quantity_reserved <= quantity_on_hand)` acts as the final line of defense at the database layer.

2. **Delivery Order State Machine Transitions & Inventory Impact**:

| From Status | To Status | Inventory Impact (within the same Transaction + `FOR UPDATE`) |
| :--- | :--- | :--- |
| *(Created)* | `PENDING` | Verify `quantity_on_hand - quantity_reserved >= qty` (for specified batches or auto-allocated unexpired FEFO batches), increment `quantity_reserved += qty`. Write `delivery_status_histories` (`NULL -> PENDING`). |
| `PENDING` | `PICKING` | No stock change. Write `delivery_status_histories`. |
| `PENDING` | `FAILED` | Release reservation: `quantity_reserved -= qty`. Write `delivery_status_histories` + `failed_reason`. |
| `PICKING` | `SHIPPING` | Deduct on-hand stock: `quantity_on_hand -= qty`, `quantity_reserved -= qty`. Write `stock_movements` (`EXPORT`, `quantity_delta = -qty`, `reference_type = 'DELIVERY_ORDER'`). Write `delivery_status_histories`. |
| `PICKING` | `FAILED` | Release reservation: `quantity_reserved -= qty`. Write `delivery_status_histories` + `failed_reason`. |
| `SHIPPING` | `DELIVERED` | No stock change (already deducted upon dispatch). Write `delivery_status_histories`. |
| `SHIPPING` | `FAILED` | Restock items into warehouse (when `restock = true`, default `true`): `quantity_on_hand += qty`, write `stock_movements` (`RETURN`, `quantity_delta = +qty`). Write `delivery_status_histories` + `failed_reason`. |

- Any transition outside this table (e.g., `DELIVERED -> SHIPPING`, `PENDING -> DELIVERED`, `FAILED -> PICKING`) is rejected with HTTP `409 Conflict`.
- Updates to `delivery_orders` enforce `WHERE id = $1 AND version = $2` (or `SELECT ... FOR UPDATE`) to prevent concurrent requests from overwriting state.

---

## 3. Core API Specification

Base path: `/api/v1` — JSON format, standard pagination `?page=1&limit=20`.

### 3.1. Auth & Users
| Method | Endpoint | Roles | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/auth/login` | Public | Authenticate user and return `accessToken`, `refreshToken`, and user info |
| `POST` | `/auth/refresh` | Public | Issue a new `accessToken` from a valid `refreshToken` |
| `POST` | `/auth/logout` | Authenticated | Revoke session / add token to Redis blacklist |
| `GET` | `/auth/me` | Authenticated | Get current authenticated user & assigned branch |
| `GET` | `/users` | `ADMIN` | List users (filter by `branchId`, `role`, `isActive`) |
| `POST` | `/users` | `ADMIN` | Create a staff account and assign `role`, `branchId` |
| `PATCH` | `/users/:id` | `ADMIN` | Update `role`, `branchId`, or activate/deactivate account |

### 3.2. Warehouse Branches
| Method | Endpoint | Roles | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/branches` | Authenticated | List branches (branch-scoped roles see only their own branch or a reduced catalog) |
| `GET` | `/branches/:id` | Authenticated | Get details of a single branch |
| `POST` | `/branches` | `ADMIN` | Create a new branch |
| `PATCH` | `/branches/:id` | `ADMIN` | Update branch details or active status |

### 3.3. Products
| Method | Endpoint | Roles | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/products` | Authenticated | List products (search by `sku`, `name`, paginated) |
| `GET` | `/products/:id` | Authenticated | Get product details |
| `POST` | `/products` | `ADMIN`, `WAREHOUSE_MANAGER` | Create a new product |
| `PATCH` | `/products/:id` | `ADMIN`, `WAREHOUSE_MANAGER` | Update product details and minimum stock threshold |
| `DELETE` | `/products/:id` | `ADMIN` | Deactivate product (`is_active = false`) |

### 3.4. Batches & Inventory
| Method | Endpoint | Roles | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/inventory/summary` | Authenticated | Aggregated stock by `branchId` & `productId` (from `v_branch_product_inventory` + Redis cache), filter low-stock items |
| `GET` | `/batches` | Authenticated | List batches (filter by `branchId`, `productId`, `expiringWithinDays`, `inStockOnly`; default sort `expired_at ASC`) |
| `GET` | `/batches/:id` | Authenticated | Get details of a single batch |
| `POST` | `/inventory/import` | `ADMIN`, `WAREHOUSE_MANAGER` | Import stock: create a new batch or top up an existing `(branchId, productId, batchNumber)` batch, write `stock_movements (IMPORT)` |
| `POST` | `/inventory/export` | `ADMIN`, `WAREHOUSE_MANAGER` | Manual export from a specific batch or automatic FEFO export (transaction + `FOR UPDATE`, anti-negative stock) |
| `POST` | `/inventory/adjust` | `ADMIN`, `WAREHOUSE_MANAGER` | Inventory count adjustment (+/-) on a specific batch with a reason (transaction + `FOR UPDATE`, anti-negative stock) |
| `GET` | `/inventory/movements` | Authenticated | Stock movement ledger (filter by `branchId`, `productId`, `batchId`, `type`, `fromDate`, `toDate`) |

### 3.5. Delivery Orders & Status History
| Method | Endpoint | Roles | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/delivery-orders` | Authenticated | List delivery orders (filter by `branchId`, `status`, `assignedTo`, `search`) |
| `GET` | `/delivery-orders/:id` | Authenticated | Get order details including `items` (per batch) and `statusHistories` |
| `POST` | `/delivery-orders` | `ADMIN`, `WAREHOUSE_MANAGER`, `DISPATCHER` | Create a delivery order in `PENDING` status, auto-allocate FEFO or specified batches + lock and reserve `quantity_reserved` |
| `PATCH` | `/delivery-orders/:id/assign` | `ADMIN`, `WAREHOUSE_MANAGER` | Assign dispatcher/delivery staff (`assignedTo`) |
| `PATCH` | `/delivery-orders/:id/status` | `ADMIN`, `WAREHOUSE_MANAGER`, `DISPATCHER` | Transition order status via State Machine (with `note` / `failedReason` / `restock`), handle stock atomically + emit WebSocket event |
| `GET` | `/delivery-orders/:id/history` | Authenticated | Retrieve order status transition timeline |

### 3.6. Background Report Exports (Reports — RabbitMQ)
| Method | Endpoint | Roles | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/reports` | `ADMIN`, `WAREHOUSE_MANAGER` | Create `report_jobs` (`PENDING`), enqueue message to RabbitMQ, return `202 Accepted` + `jobId` |
| `GET` | `/reports` | Authenticated | List report jobs and statuses (`PENDING`/`PROCESSING`/`COMPLETED`/`FAILED`) |
| `GET` | `/reports/:id` | Authenticated | Get details of a single report job |
| `GET` | `/reports/:id/download` | Authenticated | Stream `.xlsx` or `.pdf` file download when `status = COMPLETED` |

### 3.7. System & Real-Time
- **REST**:
  - `GET /api/v1/health`: Check connectivity to PostgreSQL, Redis (and RabbitMQ when queue is enabled).
  - `GET /metrics` *(Phase 2)*: Prometheus metrics endpoint.
- **WebSocket (Socket.IO — namespace `/realtime`)**:
  - Handshake requires a valid JWT; the server automatically joins the socket to `branch:{branchId}` (or `branch:all` for `ADMIN`) and `user:{userId}`.
  - Server-emitted events:
    - `delivery.created`: Emitted when a new delivery order is created.
    - `delivery.status_updated`: Emitted when an order transitions state (includes `orderId`, `orderCode`, `branchId`, `fromStatus`, `toStatus`, `changedBy`, `updatedAt`).
    - `inventory.updated`: Emitted when batch inventory changes.
    - `report.status_updated`: Sent privately to `user:{userId}` when the worker completes or fails a report export.

---

## 4. Implementation Roadmap (Independent Tasks, Easy to Hard)

Each task is scoped independently with clear acceptance criteria for sequential delivery.

### Phase 1 — Web MVP

#### Group A: Foundation & Database (Easy)

- **Task 01 — Bootstrap NestJS Backend & Infrastructure Connections**
  - **Scope**: `/backend`
  - **Details**: Initialize NestJS (TypeScript) project, configure `@nestjs/config`, ValidationPipe, standard exception filter, integrate Prisma (PostgreSQL) and Redis client, and implement `GET /api/v1/health`.
  - **Done when**: Running `docker compose up -d postgres redis` and `cd backend && npm run start:dev`, `GET /api/v1/health` returns `200 OK` confirming PostgreSQL and Redis are both `up`.

- **Task 02 — Database Schema, Constraints & Sample Data Seed**
  - **Scope**: `/backend/prisma`
  - **Details**: Author the full schema of 9 tables + view `v_branch_product_inventory` + anti-negative stock `CHECK` constraints + indexes per Section 2; create the initial migration; write an idempotent seed script creating 1 `ADMIN`, 2 branches, staff for each role, 5–10 products, and several batches with varying expiration dates.
  - **Done when**: Migration runs cleanly on a fresh DB, idempotent seed succeeds, and attempting to set `quantity_on_hand = -1` directly in SQL is rejected by PostgreSQL.

- **Task 03 — Bootstrap React + Vite + Tailwind Frontend & App Shell**
  - **Scope**: `/frontend`
  - **Details**: Initialize Vite React TypeScript + Tailwind CSS + React Router, configure API client (auto-attach Bearer token and handle token refresh/401), and build the layout shell (module navigation Sidebar, Header showing user & branch).
  - **Done when**: `cd frontend && npm run dev` runs cleanly and navigates across placeholder pages with zero console errors.

#### Group B: Authentication & Core Catalog (Easy → Medium)

- **Task 04 — Backend Auth (JWT) & Role/Branch RBAC**
  - **Scope**: `/backend`
  - **Details**: Build the `auth` module (`login`, `refresh`, `logout` with Redis blacklist, `me`), `JwtAuthGuard`, `RolesGuard`, branch-scoping guard/decorator for non-admins, and `users` CRUD module for `ADMIN`.
  - **Done when**: Logging in with seeded accounts returns JWTs, unauthorized roles or cross-branch requests receive `403 Forbidden`, and logout invalidates the session.

- **Task 05 — Frontend Login, Protected Routes & User Management**
  - **Scope**: `/frontend`
  - **Details**: Build the Login page, `AuthContext` session state, role-aware `ProtectedRoute` and menu visibility, and the User Management page (visible to `ADMIN` only).
  - **Done when**: Logging in as each role (`ADMIN`, `WAREHOUSE_MANAGER`, `DISPATCHER`) renders the expected menus and enforces the right data scope.

- **Task 06 — Warehouse Branches & Products CRUD (Backend + Frontend)**
  - **Scope**: `/backend`, `/frontend`
  - **Details**: Implement APIs and UI for managing `branches` and `products` (search by code/name, pagination, create, update, deactivate).
  - **Done when**: Creating, editing, and filtering branches and products work smoothly in the UI, and duplicate `code`/`sku` validation returns clear error messages.

#### Group C: Batches & Anti-Negative Stock Inventory (Medium → Hard)

- **Task 07 — Backend Batch Management & Import/Export/Adjustment (Locking & Redis Cache)**
  - **Scope**: `/backend`
  - **Details**: Build `inventory` & `batches` modules: inventory summary (`v_branch_product_inventory` + Redis cache with invalidation), batch list (expiring-soon filters), batch import, manual/FEFO export, and stock adjustment using `$transaction` + `SELECT ... FOR UPDATE ORDER BY id ASC`, writing `stock_movements`. Write a concurrency test simulating parallel export requests against the same batch.
  - **Done when**: Under concurrent export requests exceeding available stock, only valid requests succeed while the rest fail with insufficient stock, `quantity_on_hand` never goes negative, and balances match the sum of `stock_movements`.

- **Task 08 — Frontend Inventory, Batches & Stock Movement Ledger**
  - **Scope**: `/frontend`
  - **Details**: Build the branch inventory overview page (highlighting products below `min_stock_threshold` and expiring batches), batch details table, Import / Export / Adjust modals, and filterable `stock_movements` history tab.
  - **Done when**: A warehouse manager can complete the full loop in the UI: import a new batch → see stock increase → perform FEFO export → reconcile changes in the movement ledger.

#### Group D: Delivery Orders, State Machine & Real-Time (Hard)

- **Task 09 — Backend Delivery Orders & Inventory-Coupled State Machine**
  - **Scope**: `/backend`
  - **Details**: Build `delivery-orders` module: create order (auto FEFO or specified batches, lock and increment `quantity_reserved`), assign dispatcher, transition status per Section 2.5 (deduct stock on `PICKING -> SHIPPING`, release reservation or restock on `FAILED`), write `delivery_status_histories`, and prevent race conditions with transactions + locking/versioning. Write unit/integration tests covering all valid and invalid transitions.
  - **Done when**: All transitions follow the specification, inventory (`on_hand`, `reserved`, `stock_movements`) stays 100% consistent, and invalid transitions return `409 Conflict`.

- **Task 10 — Backend Real-Time Gateway (Socket.IO)**
  - **Scope**: `/backend`
  - **Details**: Implement a NestJS WebSocketGateway (Socket.IO) authenticating JWT on connection, auto-joining `branch:{branchId}` / `branch:all` / `user:{userId}` rooms, and emitting `delivery.created`, `delivery.status_updated`, and `inventory.updated` from services after DB transactions commit.
  - **Done when**: Connected Socket.IO clients immediately receive events for new orders and status changes in their own branch without leaking events from other branches.

- **Task 11 — Frontend Real-Time Delivery Order Dispatching**
  - **Scope**: `/frontend`
  - **Details**: Build the delivery orders list and detail views (filter by status/branch), order creation form selecting products/batches, staff assignment, dynamic action buttons driven by State Machine & role permissions, `delivery_status_histories` timeline, and Socket.IO integration for live table updates and toast notifications.
  - **Done when**: With 2 browser tabs open (Warehouse Manager and Dispatcher), transitioning an order in one tab updates the status and timeline in the other tab immediately without reloading.

#### Group E: Large Report Exports via RabbitMQ (Hard)

- **Task 12 — Backend Background Report Export System (RabbitMQ Producer & Worker)**
  - **Scope**: `/backend`
  - **Details**: Integrate RabbitMQ (`docker compose --profile queue up -d rabbitmq`), implement `POST /reports` to create `report_jobs` and publish to `report.export.queue`; build a worker consumer reading data in batches/streams to generate `.xlsx` (ExcelJS) and `.pdf` (PDFKit or lightweight equivalent), persist output files, update job status, emit `report.status_updated` over WebSocket, and expose `GET /reports/:id/download`.
  - **Done when**: Report requests return `202 Accepted` immediately, the worker processes large datasets (e.g., thousands of rows) without blocking the API, and downloaded `.xlsx`/`.pdf` files open cleanly.

- **Task 13 — Frontend Reports Page & Phase 1 End-to-End Verification**
  - **Scope**: `/frontend`, `/docs`
  - **Details**: Build the Reports page (report type selector, Excel/PDF format, branch/date filters, real-time job status table, download button); verify the full Phase 1 E2E workflow (Auth → Branches/Products → Batch Import → Delivery Order → Real-Time State Machine → Report Export) and fix any integration issues found.
  - **Done when**: All Phase 1 business workflows run smoothly end-to-end in the dev environment.

---

### Phase 2 — Infrastructure & Operations (Implemented after Phase 1 stabilizes)

- **Task 14 — Multi-Stage Docker Packaging, Isolated Internal Network & Nginx Reverse Proxy**
  - **Scope**: `/infra`, `/backend/Dockerfile`, `/frontend/Dockerfile`, `docker-compose.prod.yml`
  - **Details**: Author optimized multi-stage Dockerfiles for Frontend (static build served via Nginx), Backend API, and Backend Worker; isolate Docker networks (`public_net` for Nginx, `internal_net` for API/Worker/Postgres/Redis/RabbitMQ — no external ports exposed for DB/Redis/RabbitMQ); configure Nginx reverse proxy for `/api`, `/`, and WebSocket `/socket.io/`.
  - **Done when**: The entire production stack starts via Docker Compose exposing only HTTP through Nginx, with Web, API, Socket.IO, and Worker operating normally.

- **Task 15 — Monitoring Stack (Prometheus, Grafana, Node Exporter, cAdvisor)**
  - **Scope**: `/infra/monitoring`, `/backend`
  - **Details**: Expose `/metrics` on NestJS (request count, latency, HTTP 4xx/5xx error rate); enable RabbitMQ's Prometheus plugin (queue backlog); deploy Prometheus, Node Exporter, cAdvisor, and Grafana with a pre-provisioned dashboard monitoring per-container CPU/RAM, RabbitMQ queue backlog, and API error rates.
  - **Done when**: Grafana displays real-time panels for container resources, API request/error rates, and RabbitMQ queue depth.

- **Task 16 — GitHub Actions CI/CD (Build, Tag, Deploy & Rollback)**
  - **Scope**: `/.github/workflows`, `/infra`
  - **Details**: Create CI workflow (lint, typecheck, test), CD workflow building and pushing SHA/release-tagged Docker images to the registry and deploying by image tag, and a `rollback.yml` workflow allowing rapid recovery to any previous image tag.
  - **Done when**: Pushing code runs a green build/test pipeline, publishes properly tagged images, and both tag-based deploy and rollback flows are verified.
