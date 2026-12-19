# Phase 1 — Hướng dẫn chạy & Báo cáo Kiểm thử End-to-End (E2E)

Tài liệu này ghi nhận quy trình khởi động môi trường dev đầy đủ cho **Phase 1** và kết quả kiểm thử E2E sau khi hoàn thành **Task 13** (Trang Báo cáo Frontend & Tích hợp Real-time `report.status_updated`).

> **Lưu ý:** Không thay đổi `docs/spec.md` và không thay đổi các Prisma migration đã áp dụng.

---

## 1. Khởi động môi trường Dev đầy đủ (Phase 1)

1. **Hạ tầng (PostgreSQL, Redis, RabbitMQ)**:
   ```bash
   docker compose -f docker-compose.yml --profile queue up -d postgres redis rabbitmq
   ```

2. **Backend API (`http://localhost:3000/api/v1`)**:
   ```bash
   cd backend && npm run start:dev
   ```
   *(Hoặc sau khi build: `node dist/src/main.js` — lưu ý script `start:prod` trong `backend/package.json` hiện trỏ tới `dist/main` trong khi NestJS xuất ra `dist/src/main.js`.)*

3. **Backend Report Worker (Consumer `report.export.queue`)**:
   ```bash
   cd backend && npm run build && npm run start:worker
   ```
   *(Hoặc chế độ dev: `cd backend && npm run start:worker:dev`.)*

4. **Frontend Vite Dev Server (`http://localhost:5173`)**:
   ```bash
   cd frontend && npm run dev
   ```

5. **Kiểm tra sức khỏe dịch vụ**:
   ```bash
   curl http://localhost:3000/api/v1/health
   ```
   Kỳ vọng trả về HTTP `200` với `database`, `redis`, `rabbitmq` đều `status: "up"`.

---

## 2. Lỗi tích hợp phát hiện & đã khắc phục trong quá trình E2E

| Vấn đề | Nguyên nhân | Cách khắc phục |
| :--- | :--- | :--- |
| Trình duyệt không đọc được tên file từ header `Content-Disposition` khi tải báo cáo cross-origin (`http://localhost:5173` → `http://localhost:3000`) | `app.enableCors(...)` trong `backend/src/main.ts` chưa khai báo `exposedHeaders: ['Content-Disposition']` | Bổ sung `exposedHeaders: ['Content-Disposition']` vào `app.enableCors(...)` trong `backend/src/main.ts`. Đã kiểm chứng lại qua CORS preflight (`OPTIONS`) và `GET /api/v1/reports/:id/download`. |

*Ghi chú khác (không sửa trong phạm vi Task 13):* `backend/package.json` có `"start:prod": "node dist/main"`, trong khi output build thực tế là `backend/dist/src/main.js`. Nên đồng bộ ở Task 14 (đóng gói Docker/production).

---

## 3. Kết quả kiểm thử E2E Phase 1

### 3.1. Kiểm thử tích hợp API, Socket.IO, RabbitMQ, File XLSX/PDF & CORS

Ngày chạy: `2026-12-19` — Toàn bộ **6/6** nhóm kiểm thử đều **PASS**:

| # | Kịch bản | Nội dung kiểm chứng | Kết quả |
| :---: | :--- | :--- | :---: |
| 0 | **Health Check** | `GET /api/v1/health` xác nhận `database`, `redis`, `rabbitmq` đều `up` | **PASS** |
| 1 | **Auth & RBAC** | Đăng nhập `ADMIN`, `WAREHOUSE_MANAGER` (HN & HCM), `DISPATCHER` (HN); `GET /auth/me`; `POST /auth/refresh`; `POST /auth/logout` đưa token vào Redis blacklist (`GET /auth/me` trả `401`); `DISPATCHER` bị chặn `403` trên `/users` và `POST /reports`; `WAREHOUSE_MANAGER` HN bị chặn `403` khi truy cập dữ liệu chi nhánh HCM | **PASS** |
| 2 | **Chi nhánh & Sản phẩm** | Tạo/sửa/lọc chi nhánh và sản phẩm; tạo trùng `code` hoặc `sku` trả `409 Conflict` | **PASS** |
| 3 | **Tồn kho, FEFO & Sổ cái** | Nhập 2 lô khác hạn sử dụng (30 + 40 = 70) → `GET /inventory/summary` = 70 → xuất FEFO 35 (trừ đúng lô hết hạn trước 30 + lô sau 5) → thử xuất vượt tồn (100) bị từ chối chống âm kho → điều chỉnh kiểm kê +5 → đối chiếu tổng `quantityDelta` trong `stock_movements` = 40 khớp tuyệt đối với `quantityOnHand` | **PASS** |
| 4 | **Đơn giao hàng & Real-time** | Kết nối 4 Socket.IO client (`ADMIN`, `WAREHOUSE_MANAGER` HN, `DISPATCHER` HN, `WAREHOUSE_MANAGER` HCM); tạo đơn HN giữ chỗ tồn (`quantityReserved = 10`) → HN & ADMIN nhận `delivery.created`, HCM **không** nhận; gán nhân viên; chuyển `PENDING → PICKING → SHIPPING → DELIVERED` → HN nhận đủ 3 sự kiện `delivery.status_updated`, HCM **không** nhận; chuyển sai `DELIVERED → SHIPPING` trả `409 Conflict`; nhánh `PENDING → FAILED` giải phóng giữ chỗ; nhánh `SHIPPING → FAILED` (`restock: true`) hoàn tồn về kho; số dư cuối cùng `onHand = 30, reserved = 0` | **PASS** |
| 5 | **Xuất báo cáo nền (RabbitMQ)** | Gửi 5 yêu cầu (`INVENTORY_SUMMARY` XLSX/PDF, `STOCK_MOVEMENTS` XLSX, `DELIVERY_ORDERS` PDF, `EXPIRING_BATCHES` XLSX) bằng `ADMIN` và `WAREHOUSE_MANAGER` → nhận `202 Accepted` (`PENDING`) → nhận `report.status_updated` (`COMPLETED`) qua Socket.IO → tải file kèm `Origin: http://localhost:5173` thấy `Access-Control-Expose-Headers: Content-Disposition` và header `Content-Disposition` hợp lệ → parse `.xlsx` bằng ExcelJS đọc được sheet/row, file `.pdf` có chữ ký `%PDF-` hợp lệ → `WAREHOUSE_MANAGER` tải job của `ADMIN` bị chặn `403` | **PASS** |

### 3.2. Kiểm thử Preflight CORS & Frontend Dev Server

- `OPTIONS /api/v1/reports/:id/download` với `Origin: http://localhost:5173` → HTTP `204`, `Access-Control-Allow-Origin: http://localhost:5173`, `Access-Control-Allow-Credentials: true`, `Access-Control-Expose-Headers: Content-Disposition`.
- `GET http://localhost:5173/` → HTTP `200`, `text/html`.

### 3.3. Danh sách kiểm tra thủ công trên trình duyệt (`/reports`)

Do mật khẩu seed không được chia sẻ ra công cụ ngoài, khi mở `http://localhost:5173` trên trình duyệt nên xác nhận nhanh các điểm giao diện sau:

1. Đăng nhập `DISPATCHER`: không thấy mục **Báo cáo** trên Sidebar; vào trực tiếp `/reports` bị chặn theo `ProtectedRoute`.
2. Đăng nhập `WAREHOUSE_MANAGER`: mục Chi nhánh trong form tạo báo cáo bị khóa cố định theo chi nhánh trực thuộc; chỉ thấy các job của mình.
3. Đăng nhập `ADMIN`: chọn được "Tất cả chi nhánh" hoặc từng chi nhánh; thấy cột **Người yêu cầu** và toàn bộ job trong hệ thống.
4. Đổi loại báo cáo giữa `INVENTORY_SUMMARY`, `STOCK_MOVEMENTS`, `DELIVERY_ORDERS`, `EXPIRING_BATCHES`: form tự hiển thị đúng nhóm bộ lọc tương ứng.
5. Tạo báo cáo `.xlsx` và `.pdf`: nhận toast `202 Accepted`, dòng job tự đổi `PENDING → PROCESSING → COMPLETED` không cần F5, toast xanh khi hoàn tất kèm tên file và số dòng, nút **Tải xuống** tải về đúng tên file từ `Content-Disposition`.
