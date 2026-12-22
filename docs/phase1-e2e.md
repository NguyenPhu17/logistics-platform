# Phase 1 — Dev Runbook & End-to-End (E2E) Test Report

This document records the full **Phase 1** local development startup procedure and the E2E verification results after completing **Task 13** (Frontend Reports Page & Real-Time `report.status_updated` Integration).

> **Note:** Do not modify `docs/spec.md` and do not modify already-applied Prisma migrations.

---

## 1. Starting the Full Dev Environment (Phase 1)

1. **Infrastructure (PostgreSQL, Redis, RabbitMQ)**:
   ```bash
   docker compose -f docker-compose.yml --profile queue up -d postgres redis rabbitmq
   ```

2. **Backend API (`http://localhost:3000/api/v1`)**:
   ```bash
   cd backend && npm run start:dev
   ```
   *(Or after building: `node dist/src/main.js` — note that the `start:prod` script in `backend/package.json` currently points to `dist/main` whereas NestJS outputs `dist/src/main.js`.)*

3. **Backend Report Worker (`report.export.queue` consumer)**:
   ```bash
   cd backend && npm run build && npm run start:worker
   ```
   *(Or dev mode: `cd backend && npm run start:worker:dev`.)*

4. **Frontend Vite Dev Server (`http://localhost:5173`)**:
   ```bash
   cd frontend && npm run dev
   ```

5. **Service Health Check**:
   ```bash
   curl http://localhost:3000/api/v1/health
   ```
   Expected response: HTTP `200` with `database`, `redis`, and `rabbitmq` all reporting `status: "up"`.

---

## 2. Integration Issue Found & Fixed During E2E

| Issue | Root Cause | Resolution |
| :--- | :--- | :--- |
| Browser could not read the filename from the `Content-Disposition` header when downloading reports cross-origin (`http://localhost:5173` → `http://localhost:3000`) | `app.enableCors(...)` in `backend/src/main.ts` did not declare `exposedHeaders: ['Content-Disposition']` | Added `exposedHeaders: ['Content-Disposition']` to `app.enableCors(...)` in `backend/src/main.ts`. Re-verified via CORS preflight (`OPTIONS`) and `GET /api/v1/reports/:id/download`. |

*Additional note (out of scope for Task 13):* `backend/package.json` defines `"start:prod": "node dist/main"`, while the actual compiled entry point is `backend/dist/src/main.js`. Align this in Task 14 (Docker/production packaging).

---

## 3. Phase 1 E2E Test Results

### 3.1. API, Socket.IO, RabbitMQ, XLSX/PDF File & CORS Integration Tests

Execution date: `2026-12-19` — All **6/6** test suites **PASSED**:

| # | Scenario | Verification Details | Result |
| :---: | :--- | :--- | :---: |
| 0 | **Health Check** | `GET /api/v1/health` confirmed `database`, `redis`, and `rabbitmq` are all `up` | **PASS** |
| 1 | **Auth & RBAC** | Logged in as `ADMIN`, `WAREHOUSE_MANAGER` (HN & HCM), and `DISPATCHER` (HN); verified `GET /auth/me`, `POST /auth/refresh`, and `POST /auth/logout` blacklisting tokens in Redis (`GET /auth/me` returned `401`); `DISPATCHER` blocked with `403` on `/users` and `POST /reports`; HN `WAREHOUSE_MANAGER` blocked with `403` when accessing HCM branch data | **PASS** |
| 2 | **Branches & Products** | Created, updated, and filtered branches and products; duplicate `code` or `sku` returned `409 Conflict` | **PASS** |
| 3 | **Inventory, FEFO & Ledger** | Imported 2 batches with different expiration dates (30 + 40 = 70) → `GET /inventory/summary` = 70 → FEFO export of 35 (deducted 30 from earliest-expiring batch + 5 from next batch) → over-export attempt (100) rejected to prevent negative stock → stock adjustment of +5 → sum of `quantityDelta` in `stock_movements` = 40 matched `quantityOnHand` exactly | **PASS** |
| 4 | **Delivery Orders & Real-Time** | Connected 4 Socket.IO clients (`ADMIN`, HN `WAREHOUSE_MANAGER`, HN `DISPATCHER`, HCM `WAREHOUSE_MANAGER`); created HN order reserving stock (`quantityReserved = 10`) → HN & ADMIN received `delivery.created`, HCM did **not**; assigned dispatcher; transitioned `PENDING → PICKING → SHIPPING → DELIVERED` → HN received all 3 `delivery.status_updated` events, HCM did **not**; invalid transition `DELIVERED → SHIPPING` returned `409 Conflict`; `PENDING → FAILED` released reservation; `SHIPPING → FAILED` (`restock: true`) restocked inventory; final balance `onHand = 30, reserved = 0` | **PASS** |
| 5 | **Background Report Exports (RabbitMQ)** | Submitted 5 jobs (`INVENTORY_SUMMARY` XLSX/PDF, `STOCK_MOVEMENTS` XLSX, `DELIVERY_ORDERS` PDF, `EXPIRING_BATCHES` XLSX) as `ADMIN` and `WAREHOUSE_MANAGER` → received `202 Accepted` (`PENDING`) → received `report.status_updated` (`COMPLETED`) via Socket.IO → downloaded files with `Origin: http://localhost:5173` confirming `Access-Control-Expose-Headers: Content-Disposition` and valid `Content-Disposition` header → parsed `.xlsx` with ExcelJS confirming sheets/rows and verified `%PDF-` signature for `.pdf` → `WAREHOUSE_MANAGER` attempting to download `ADMIN`'s job was blocked with `403` | **PASS** |

### 3.2. CORS Preflight & Frontend Dev Server Checks

- `OPTIONS /api/v1/reports/:id/download` with `Origin: http://localhost:5173` → HTTP `204`, `Access-Control-Allow-Origin: http://localhost:5173`, `Access-Control-Allow-Credentials: true`, `Access-Control-Expose-Headers: Content-Disposition`.
- `GET http://localhost:5173/` → HTTP `200`, `text/html`.

### 3.3. Manual Browser Verification Checklist (`/reports`)

Because seed passwords are not shared with external tools, verify the following UI behaviors manually at `http://localhost:5173`:

1. Sign in as `DISPATCHER`: the **Reports** menu item is hidden in the Sidebar; navigating directly to `/reports` is blocked by `ProtectedRoute`.
2. Sign in as `WAREHOUSE_MANAGER`: the Branch field in the report request form is locked to the user's assigned branch; only the user's own jobs are listed.
3. Sign in as `ADMIN`: can choose "All branches" or a specific branch; sees the **Requested By** column and all jobs system-wide.
4. Switch report types between `INVENTORY_SUMMARY`, `STOCK_MOVEMENTS`, `DELIVERY_ORDERS`, and `EXPIRING_BATCHES`: the form dynamically displays the matching filter inputs.
5. Generate `.xlsx` and `.pdf` reports: receives a `202 Accepted` toast, the job row updates live `PENDING → PROCESSING → COMPLETED` without refreshing the page, a success toast appears with filename and row count, and clicking **Download** saves the file using the filename from `Content-Disposition`.
