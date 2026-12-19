# Kế hoạch Triển khai — Nền tảng Quản lý Kho Vận Đa chi nhánh & Giao hàng Real-time

Tài liệu này bám sát phạm vi và công nghệ cố định trong `docs/spec.md` và quy tắc trong `AGENTS.md`.

---

## 1. Kiến trúc tổng thể & Quyết định kỹ thuật

- **Frontend (`/frontend`)**: React + Vite + TypeScript + Tailwind CSS, kết nối REST API và Socket.IO.
- **Backend (`/backend`)**: NestJS (TypeScript), gồm:
  - **API Server**: Xử lý REST API, xác thực JWT/RBAC, nghiệp vụ kho, state machine giao hàng, WebSocket Gateway (Socket.IO).
  - **Report Worker**: Consumer đọc job từ RabbitMQ để xuất báo cáo Excel/PDF lớn không chặn request HTTP.
- **Database**: PostgreSQL 16 (khuyến nghị dùng **Prisma** để quản lý schema/migration rõ ràng và hỗ trợ `$transaction` + raw SQL `SELECT ... FOR UPDATE`).
- **Cache**: Redis 7 (cache tổng tồn kho theo chi nhánh, invalidation khi nhập/xuất/điều chỉnh; lưu trạng thái refresh token/blacklist khi logout).
- **Message Broker**: RabbitMQ 3.13 (hàng đợi xuất báo cáo nền `report.export.queue`).
- **Real-time**: Socket.IO (namespace `/realtime`, phân room theo chi nhánh `branch:{branchId}` và `user:{userId}`).

---

## 2. Thiết kế Database Schema PostgreSQL

### 2.1. Mô hình quan hệ thực thể (ERD)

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

### 2.2. Nguyên tắc thiết kế quan hệ cốt lõi

- **Chi nhánh (`branches`) – Sản phẩm (`products`) – Lô hàng (`product_batches`)**:
  - `products` là danh mục sản phẩm dùng chung toàn hệ thống (định danh duy nhất bằng `sku`).
  - `product_batches` là thực thể giao điểm của `branch_id` + `product_id` + `batch_number`, lưu trực tiếp ngày nhập (`imported_at`), hạn sử dụng (`expired_at`), tồn thực tế (`quantity_on_hand`) và tồn đang giữ chỗ cho đơn (`quantity_reserved`).
  - **`product_batches` là nguồn chân lý duy nhất (Single Source of Truth)** cho tồn kho hiện tại. Tổng tồn kho theo `(branch_id, product_id)` được tính từ `product_batches` (thông qua SQL View `v_branch_product_inventory` kết hợp Redis cache) để tránh lệch dữ liệu khi đồng bộ 2 bảng.
- **Lô hàng (`product_batches`) – Sổ cái tồn kho (`stock_movements`)**:
  - Mọi thay đổi số lượng tồn thực tế (nhập kho, xuất kho, hoàn hàng, kiểm kê) đều phải ghi 1 dòng bất biến (append-only) vào `stock_movements` kèm `balance_before`, `balance_after` và `reference_id`.
- **Đơn giao hàng (`delivery_orders`) – Chi tiết đơn (`delivery_order_items`) – Lịch sử trạng thái (`delivery_status_histories`)**:
  - Mỗi đơn thuộc đúng 1 chi nhánh xuất hàng (`branch_id`).
  - Mỗi dòng `delivery_order_items` gắn đích danh tới 1 `batch_id` (do người dùng chọn hoặc hệ thống tự phân bổ theo chuẩn **FEFO — First Expired, First Out**).
  - Mọi lần chuyển trạng thái của đơn đều ghi 1 bản ghi mới vào `delivery_status_histories` (`from_status`, `to_status`, `changed_by`, `note`, `created_at`).

### 2.3. Kiểu ENUM

| Enum | Giá trị |
| :--- | :--- |
| `user_role` | `ADMIN`, `WAREHOUSE_MANAGER`, `DISPATCHER` |
| `stock_movement_type` | `IMPORT`, `EXPORT`, `RETURN`, `ADJUSTMENT` |
| `delivery_status` | `PENDING`, `PICKING`, `SHIPPING`, `DELIVERED`, `FAILED` |
| `report_type` | `INVENTORY_SUMMARY`, `STOCK_MOVEMENTS`, `DELIVERY_ORDERS`, `EXPIRING_BATCHES` |
| `report_format` | `XLSX`, `PDF` |
| `report_status` | `PENDING`, `PROCESSING`, `COMPLETED`, `FAILED` |

### 2.4. Chi tiết các bảng

#### 1) `branches` (Chi nhánh kho)
| Cột | Kiểu dữ liệu | Ràng buộc & Ghi chú |
| :--- | :--- | :--- |
| `id` | `UUID` | PK, default `gen_random_uuid()` |
| `code` | `VARCHAR(32)` | UNIQUE, NOT NULL (VD: `WH-HN-01`) |
| `name` | `VARCHAR(150)` | NOT NULL |
| `address` | `TEXT` | NOT NULL |
| `phone` | `VARCHAR(20)` | NULLABLE |
| `is_active` | `BOOLEAN` | NOT NULL, DEFAULT `true` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |

#### 2) `users` (Người dùng & Phân quyền)
| Cột | Kiểu dữ liệu | Ràng buộc & Ghi chú |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `email` | `VARCHAR(255)` | UNIQUE, NOT NULL |
| `password_hash` | `VARCHAR(255)` | NOT NULL (bcrypt/argon2) |
| `full_name` | `VARCHAR(150)` | NOT NULL |
| `role` | `user_role` | NOT NULL |
| `branch_id` | `UUID` | FK → `branches(id)`, NULLABLE (`ADMIN` có thể NULL để quản trị toàn hệ thống; các role khác bắt buộc gắn chi nhánh) |
| `is_active` | `BOOLEAN` | NOT NULL, DEFAULT `true` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |

- **Index**: `(branch_id, role)`.

#### 3) `products` (Sản phẩm)
| Cột | Kiểu dữ liệu | Ràng buộc & Ghi chú |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `sku` | `VARCHAR(64)` | UNIQUE, NOT NULL |
| `name` | `VARCHAR(200)` | NOT NULL |
| `description` | `TEXT` | NULLABLE |
| `unit` | `VARCHAR(32)` | NOT NULL (VD: `hộp`, `thùng`, `cái`, `kg`) |
| `min_stock_threshold` | `INTEGER` | NOT NULL, DEFAULT `0`, `CHECK (min_stock_threshold >= 0)` |
| `is_active` | `BOOLEAN` | NOT NULL, DEFAULT `true` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |

#### 4) `product_batches` (Lô hàng & Tồn kho theo lô)
| Cột | Kiểu dữ liệu | Ràng buộc & Ghi chú |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `branch_id` | `UUID` | NOT NULL, FK → `branches(id)` |
| `product_id` | `UUID` | NOT NULL, FK → `products(id)` |
| `batch_number` | `VARCHAR(64)` | NOT NULL (VD: `LOT-202612-001`) |
| `imported_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |
| `manufactured_at` | `DATE` | NULLABLE |
| `expired_at` | `DATE` | NOT NULL |
| `initial_quantity` | `INTEGER` | NOT NULL, `CHECK (initial_quantity > 0)` |
| `quantity_on_hand` | `INTEGER` | NOT NULL, `CHECK (quantity_on_hand >= 0)` |
| `quantity_reserved` | `INTEGER` | NOT NULL, DEFAULT `0`, `CHECK (quantity_reserved >= 0)` |
| `version` | `INTEGER` | NOT NULL, DEFAULT `1` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |

- **Ràng buộc chống âm kho ở tầng DB**:
  - `CHECK (quantity_on_hand >= 0)`
  - `CHECK (quantity_reserved >= 0)`
  - `CHECK (quantity_reserved <= quantity_on_hand)`
  - `UNIQUE (branch_id, product_id, batch_number)`
- **Indexes**:
  - `(branch_id, product_id, expired_at ASC)` — tối ưu phân bổ FEFO và xem tồn kho chi nhánh.
  - `(expired_at)` `WHERE quantity_on_hand > 0` — tối ưu cảnh báo lô sắp hết hạn.

#### 5) View `v_branch_product_inventory` (Tồn kho tổng hợp theo Chi nhánh × Sản phẩm)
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

#### 6) `stock_movements` (Sổ cái lịch sử nhập – xuất – hoàn – điều chỉnh tồn kho)
| Cột | Kiểu dữ liệu | Ràng buộc & Ghi chú |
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
| `reference_id` | `UUID` | NULLABLE (ID đơn giao hàng nếu có) |
| `note` | `TEXT` | NULLABLE |
| `created_by` | `UUID` | NOT NULL, FK → `users(id)` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |

- **Indexes**: `(branch_id, created_at DESC)`, `(batch_id, created_at DESC)`, `(reference_type, reference_id)`.

#### 7) `delivery_orders` (Đơn giao hàng)
| Cột | Kiểu dữ liệu | Ràng buộc & Ghi chú |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `order_code` | `VARCHAR(32)` | UNIQUE, NOT NULL (VD: `DO-20261219-0001`) |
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

#### 8) `delivery_order_items` (Chi tiết sản phẩm & lô hàng trong đơn)
| Cột | Kiểu dữ liệu | Ràng buộc & Ghi chú |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `delivery_order_id` | `UUID` | NOT NULL, FK → `delivery_orders(id)` ON DELETE CASCADE |
| `product_id` | `UUID` | NOT NULL, FK → `products(id)` |
| `batch_id` | `UUID` | NOT NULL, FK → `product_batches(id)` |
| `quantity` | `INTEGER` | NOT NULL, `CHECK (quantity > 0)` |

- **Constraints**: `UNIQUE (delivery_order_id, batch_id)`.
- **Indexes**: `(delivery_order_id)`, `(batch_id)`.

#### 9) `delivery_status_histories` (Lịch sử trạng thái đơn giao hàng)
| Cột | Kiểu dữ liệu | Ràng buộc & Ghi chú |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `delivery_order_id` | `UUID` | NOT NULL, FK → `delivery_orders(id)` ON DELETE CASCADE |
| `from_status` | `delivery_status` | NULLABLE (`NULL` khi khởi tạo đơn ở `PENDING`) |
| `to_status` | `delivery_status` | NOT NULL |
| `changed_by` | `UUID` | NOT NULL, FK → `users(id)` |
| `note` | `TEXT` | NULLABLE |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, DEFAULT `now()` |

- **Index**: `(delivery_order_id, created_at ASC)`.

#### 10) `report_jobs` (Tác vụ xuất báo cáo chạy nền)
| Cột | Kiểu dữ liệu | Ràng buộc & Ghi chú |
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

### 2.5. Cơ chế Transaction, Locking chống âm kho & State Machine giao hàng

1. **Chống âm kho & chống Deadlock**:
   - Mọi nghiệp vụ trừ tồn (`EXPORT`), điều chỉnh giảm (`ADJUSTMENT`), giữ chỗ (`reserve`) hoặc hoàn tồn (`RETURN`) phải chạy trong `BEGIN ... COMMIT`.
   - Trước khi kiểm tra và cập nhật tồn kho của 1 hoặc nhiều lô, bắt buộc khóa bản ghi theo thứ tự tăng dần `id`:
     ```sql
     SELECT id, quantity_on_hand, quantity_reserved
     FROM product_batches
     WHERE id = ANY($1::uuid[])
     ORDER BY id ASC
     FOR UPDATE;
     ```
   - Sắp xếp `ORDER BY id ASC` đảm bảo mọi transaction cùng khóa nhiều lô theo một thứ tự cố định, loại bỏ nguy cơ deadlock.
   - Ràng buộc `CHECK (quantity_on_hand >= 0 AND quantity_reserved >= 0 AND quantity_reserved <= quantity_on_hand)` đóng vai trò lớp bảo vệ cuối cùng ở tầng Database.

2. **Chuyển đổi State Machine đơn giao hàng và tác động lên tồn kho**:

| Từ trạng thái | Sang trạng thái | Tác động tồn kho (trong cùng Transaction + `FOR UPDATE`) |
| :--- | :--- | :--- |
| *(Tạo mới)* | `PENDING` | Kiểm tra `quantity_on_hand - quantity_reserved >= qty` (theo lô chỉ định hoặc tự phân bổ FEFO lô còn hạn), tăng `quantity_reserved += qty`. Ghi `delivery_status_histories` (`NULL -> PENDING`). |
| `PENDING` | `PICKING` | Không đổi tồn kho. Ghi `delivery_status_histories`. |
| `PENDING` | `FAILED` | Giải phóng giữ chỗ: `quantity_reserved -= qty`. Ghi `delivery_status_histories` + `failed_reason`. |
| `PICKING` | `SHIPPING` | Xuất kho thực tế: `quantity_on_hand -= qty`, `quantity_reserved -= qty`. Ghi `stock_movements` (`EXPORT`, `quantity_delta = -qty`, `reference_type = 'DELIVERY_ORDER'`). Ghi `delivery_status_histories`. |
| `PICKING` | `FAILED` | Giải phóng giữ chỗ: `quantity_reserved -= qty`. Ghi `delivery_status_histories` + `failed_reason`. |
| `SHIPPING` | `DELIVERED` | Không đổi tồn kho (đã trừ khi xuất kho). Ghi `delivery_status_histories`. |
| `SHIPPING` | `FAILED` | Hoàn hàng về kho (khi `restock = true`, mặc định `true`): `quantity_on_hand += qty`, ghi `stock_movements` (`RETURN`, `quantity_delta = +qty`). Ghi `delivery_status_histories` + `failed_reason`. |

- Các chuyển trạng thái ngoài bảng trên (VD: `DELIVERED -> SHIPPING`, `PENDING -> DELIVERED`, `FAILED -> PICKING`) bị từ chối với HTTP `409 Conflict`.
- Cập nhật `delivery_orders` kiểm tra `WHERE id = $1 AND version = $2` (hoặc `SELECT ... FOR UPDATE`) để tránh 2 yêu cầu đồng thời ghi đè trạng thái.

---

## 3. Danh sách API chính

Base path: `/api/v1` — định dạng JSON, phân trang chuẩn `?page=1&limit=20`.

### 3.1. Xác thực & Người dùng (Auth & Users)
| Method | Endpoint | Quyền | Mô tả |
| :--- | :--- | :--- | :--- |
| `POST` | `/auth/login` | Public | Đăng nhập, trả `accessToken`, `refreshToken`, thông tin user |
| `POST` | `/auth/refresh` | Public | Cấp lại `accessToken` từ `refreshToken` hợp lệ |
| `POST` | `/auth/logout` | Authenticated | Thu hồi phiên / đưa token vào Redis blacklist |
| `GET` | `/auth/me` | Authenticated | Lấy thông tin người dùng hiện tại & chi nhánh trực thuộc |
| `GET` | `/users` | `ADMIN` | Danh sách người dùng (lọc theo `branchId`, `role`, `isActive`) |
| `POST` | `/users` | `ADMIN` | Tạo tài khoản nhân viên và gán `role`, `branchId` |
| `PATCH` | `/users/:id` | `ADMIN` | Cập nhật `role`, `branchId`, khóa/mở khóa tài khoản |

### 3.2. Chi nhánh kho (Branches)
| Method | Endpoint | Quyền | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/branches` | Authenticated | Danh sách chi nhánh (role chi nhánh chỉ xem chi nhánh mình hoặc danh mục rút gọn) |
| `GET` | `/branches/:id` | Authenticated | Chi tiết 1 chi nhánh |
| `POST` | `/branches` | `ADMIN` | Tạo chi nhánh mới |
| `PATCH` | `/branches/:id` | `ADMIN` | Cập nhật thông tin / trạng thái hoạt động chi nhánh |

### 3.3. Sản phẩm (Products)
| Method | Endpoint | Quyền | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/products` | Authenticated | Danh sách sản phẩm (tìm theo `sku`, `name`, phân trang) |
| `GET` | `/products/:id` | Authenticated | Chi tiết sản phẩm |
| `POST` | `/products` | `ADMIN`, `WAREHOUSE_MANAGER` | Tạo sản phẩm mới |
| `PATCH` | `/products/:id` | `ADMIN`, `WAREHOUSE_MANAGER` | Cập nhật sản phẩm, ngưỡng cảnh báo tồn tối thiểu |
| `DELETE` | `/products/:id` | `ADMIN` | Ngừng kích hoạt sản phẩm (`is_active = false`) |

### 3.4. Lô hàng & Nhập–Xuất–Tồn (Batches & Inventory)
| Method | Endpoint | Quyền | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/inventory/summary` | Authenticated | Tổng tồn theo `branchId` & `productId` (từ `v_branch_product_inventory` + Redis cache), lọc sắp hết hàng |
| `GET` | `/batches` | Authenticated | Danh sách lô hàng (lọc `branchId`, `productId`, `expiringWithinDays`, `inStockOnly`, mặc định sort `expired_at ASC`) |
| `GET` | `/batches/:id` | Authenticated | Chi tiết 1 lô hàng |
| `POST` | `/inventory/import` | `ADMIN`, `WAREHOUSE_MANAGER` | Nhập hàng: tạo lô mới hoặc cộng dồn lô cùng `(branchId, productId, batchNumber)`, ghi `stock_movements (IMPORT)` |
| `POST` | `/inventory/export` | `ADMIN`, `WAREHOUSE_MANAGER` | Xuất kho thủ công theo lô cụ thể hoặc tự động FEFO (transaction + `FOR UPDATE`, chống âm kho) |
| `POST` | `/inventory/adjust` | `ADMIN`, `WAREHOUSE_MANAGER` | Điều chỉnh kiểm kê (+/-) trên 1 lô cụ thể có lý do (transaction + `FOR UPDATE`, chống âm kho) |
| `GET` | `/inventory/movements` | Authenticated | Lịch sử nhập–xuất–hoàn–điều chỉnh (lọc theo `branchId`, `productId`, `batchId`, `type`, `fromDate`, `toDate`) |

### 3.5. Đơn giao hàng & Lịch sử trạng thái (Delivery Orders)
| Method | Endpoint | Quyền | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/delivery-orders` | Authenticated | Danh sách đơn giao hàng (lọc `branchId`, `status`, `assignedTo`, `search`) |
| `GET` | `/delivery-orders/:id` | Authenticated | Chi tiết đơn kèm `items` (từng lô) và `statusHistories` |
| `POST` | `/delivery-orders` | `ADMIN`, `WAREHOUSE_MANAGER`, `DISPATCHER` | Tạo đơn giao hàng ở trạng thái `PENDING`, tự phân bổ FEFO hoặc theo lô chỉ định + lock giữ tồn `quantity_reserved` |
| `PATCH` | `/delivery-orders/:id/assign` | `ADMIN`, `WAREHOUSE_MANAGER` | Gán nhân viên điều phối/giao hàng (`assignedTo`) |
| `PATCH` | `/delivery-orders/:id/status` | `ADMIN`, `WAREHOUSE_MANAGER`, `DISPATCHER` | Chuyển trạng thái theo State Machine (kèm `note` / `failedReason` / `restock`), xử lý tồn kho nguyên tử + phát sự kiện WebSocket |
| `GET` | `/delivery-orders/:id/history` | Authenticated | Lấy timeline lịch sử chuyển trạng thái của đơn |

### 3.6. Xuất báo cáo chạy nền (Reports — RabbitMQ)
| Method | Endpoint | Quyền | Mô tả |
| :--- | :--- | :--- | :--- |
| `POST` | `/reports` | `ADMIN`, `WAREHOUSE_MANAGER` | Khởi tạo `report_jobs` (`PENDING`), đẩy message vào RabbitMQ, trả về `202 Accepted` + `jobId` |
| `GET` | `/reports` | Authenticated | Danh sách tác vụ báo cáo và trạng thái (`PENDING`/`PROCESSING`/`COMPLETED`/`FAILED`) |
| `GET` | `/reports/:id` | Authenticated | Chi tiết 1 tác vụ báo cáo |
| `GET` | `/reports/:id/download` | Authenticated | Stream tải file `.xlsx` hoặc `.pdf` khi `status = COMPLETED` |

### 3.7. Hệ thống & Real-time
- **REST**:
  - `GET /api/v1/health`: Kiểm tra kết nối PostgreSQL, Redis (và RabbitMQ khi bật queue).
  - `GET /metrics` *(Phase 2)*: Endpoint metrics cho Prometheus.
- **WebSocket (Socket.IO — namespace `/realtime`)**:
  - Handshake yêu cầu JWT hợp lệ; server tự join socket vào room `branch:{branchId}` (hoặc `branch:all` cho `ADMIN`) và `user:{userId}`.
  - Server emit events:
    - `delivery.created`: Khi có đơn giao hàng mới.
    - `delivery.status_updated`: Khi đơn đổi trạng thái (gồm `orderId`, `orderCode`, `branchId`, `fromStatus`, `toStatus`, `changedBy`, `updatedAt`).
    - `inventory.updated`: Khi tồn kho lô thay đổi.
    - `report.status_updated`: Gửi riêng vào `user:{userId}` khi worker hoàn tất hoặc lỗi xuất báo cáo.

---

## 4. Lộ trình triển khai (Tasks độc lập từ dễ đến khó)

Mỗi task được thiết kế độc lập, có phạm vi gọn và tiêu chí nghiệm thu rõ ràng để triển khai tuần tự từng lượt.

### Phase 1 — MVP Web

#### Nhóm A: Nền tảng & Database (Dễ)

- **Task 01 — Khởi tạo Backend NestJS & Kết nối Hạ tầng**
  - **Phạm vi**: `/backend`
  - **Nội dung**: Khởi tạo project NestJS (TypeScript), cấu hình `@nestjs/config`, ValidationPipe, exception filter chuẩn, tích hợp Prisma (PostgreSQL) và Redis client, viết API `GET /api/v1/health`.
  - **Hoàn thành khi**: Chạy `docker compose up -d postgres redis` và `cd backend && npm run start:dev`, gọi `GET /api/v1/health` trả `200 OK` xác nhận PostgreSQL & Redis đều `up`.

- **Task 02 — Cài đặt Database Schema, Constraints & Seed dữ liệu mẫu**
  - **Phạm vi**: `/backend/prisma`
  - **Nội dung**: Viết toàn bộ schema 9 bảng + View `v_branch_product_inventory` + `CHECK` constraints chống âm kho + indexes theo mục 2; chạy migration đầu tiên; viết script seed tạo sẵn 1 `ADMIN`, 2 chi nhánh, nhân viên mỗi role, 5–10 sản phẩm và vài lô hàng có hạn sử dụng khác nhau.
  - **Hoàn thành khi**: Migration chạy sạch trên DB mới, seed idempotent chạy thành công, thử cập nhật `quantity_on_hand = -1` trực tiếp trong SQL bị PostgreSQL từ chối.

- **Task 03 — Khởi tạo Frontend React + Vite + Tailwind & Khung giao diện**
  - **Phạm vi**: `/frontend`
  - **Nội dung**: Khởi tạo Vite React TypeScript + Tailwind CSS + React Router, cấu hình API client (tự đính kèm Bearer token và xử lý refresh/401), dựng Layout khung (Sidebar điều hướng theo module, Header hiển thị user & chi nhánh).
  - **Hoàn thành khi**: `cd frontend && npm run dev` chạy sạch, điều hướng được giữa các trang placeholder mà không lỗi console.

#### Nhóm B: Xác thực & Danh mục cơ bản (Dễ → Trung bình)

- **Task 04 — Backend Auth (JWT) & RBAC phân quyền theo Role/Chi nhánh**
  - **Phạm vi**: `/backend`
  - **Nội dung**: Xây dựng module `auth` (`login`, `refresh`, `logout` với Redis blacklist, `me`), `JwtAuthGuard`, `RolesGuard`, decorator kiểm soát phạm vi `branch_id` cho non-admin, và module `users` CRUD cho `ADMIN`.
  - **Hoàn thành khi**: Đăng nhập bằng tài khoản seed lấy được JWT, role không đủ quyền hoặc truy cập sai chi nhánh bị chặn `403 Forbidden`, logout vô hiệu hóa phiên thành công.

- **Task 05 — Frontend Đăng nhập, Protected Routes & Quản lý người dùng**
  - **Phạm vi**: `/frontend`
  - **Nội dung**: Tạo trang Login, AuthContext lưu phiên, ProtectedRoute phân quyền menu/route theo `role`, và trang Quản lý người dùng (chỉ hiển thị với `ADMIN`).
  - **Hoàn thành khi**: Đăng nhập với từng role (`ADMIN`, `WAREHOUSE_MANAGER`, `DISPATCHER`) thấy đúng menu và truy cập đúng phạm vi dữ liệu.

- **Task 06 — CRUD Chi nhánh kho & Sản phẩm (Backend + Frontend)**
  - **Phạm vi**: `/backend`, `/frontend`
  - **Nội dung**: Xây dựng API và giao diện quản lý `branches` và `products` (tìm kiếm theo mã/tên, phân trang, tạo mới, sửa, ngừng kích hoạt).
  - **Hoàn thành khi**: Tạo/sửa/lọc chi nhánh và sản phẩm hoạt động trơn tru trên UI, validate trùng `code` / `sku` trả thông báo lỗi rõ ràng.

#### Nhóm C: Lô hàng & Nhập–Xuất–Tồn chống âm kho (Trung bình → Khó)

- **Task 07 — Backend Quản lý Lô hàng & Nghiệp vụ Nhập–Xuất–Điều chỉnh (Locking & Redis Cache)**
  - **Phạm vi**: `/backend`
  - **Nội dung**: Xây dựng module `inventory` & `batches`: xem tổng tồn (`v_branch_product_inventory` + cache Redis có invalidation), xem danh sách lô (lọc sắp hết hạn), API nhập lô, xuất kho thủ công/FEFO, điều chỉnh kiểm kê dùng `$transaction` + `SELECT ... FOR UPDATE ORDER BY id ASC`, ghi `stock_movements`. Viết test mô phỏng nhiều request xuất kho đồng thời trên cùng 1 lô.
  - **Hoàn thành khi**: Test đồng thời (concurrency test) nhiều request xuất vượt tồn kho chỉ cho phép số request hợp lệ thành công, phần còn lại lỗi thiếu tồn, `quantity_on_hand` tuyệt đối không âm và khớp tuyệt đối với tổng `stock_movements`.

- **Task 08 — Frontend Quản lý Tồn kho, Lô hàng & Sổ cái biến động**
  - **Phạm vi**: `/frontend`
  - **Nội dung**: Trang Tổng quan tồn kho theo chi nhánh (đánh dấu cảnh báo sản phẩm dưới `min_stock_threshold` và lô sắp hết hạn), bảng chi tiết từng lô, modal Nhập kho / Xuất kho / Điều chỉnh tồn, và tab Lịch sử nhập–xuất (`stock_movements`) có bộ lọc.
  - **Hoàn thành khi**: Quản lý kho thực hiện đủ chu trình nhập lô mới → xem tồn tăng → xuất kho FEFO → đối chiếu lịch sử biến động ngay trên web.

#### Nhóm D: Đơn giao hàng, State Machine & Real-time (Khó)

- **Task 09 — Backend Đơn giao hàng & State Machine gắn liền tồn kho**
  - **Phạm vi**: `/backend`
  - **Nội dung**: Xây dựng module `delivery-orders`: tạo đơn (tự phân bổ FEFO hoặc theo lô chỉ định, khóa và cộng `quantity_reserved`), gán nhân viên, API chuyển trạng thái theo bảng State Machine mục 2.5 (trừ kho khi `PICKING -> SHIPPING`, hoàn giữ chỗ / hoàn tồn khi `FAILED`), lưu `delivery_status_histories`, chống race condition bằng transaction + lock/version. Viết unit/integration test cho mọi nhánh chuyển trạng thái hợp lệ và không hợp lệ.
  - **Hoàn thành khi**: Toàn bộ chuyển trạng thái đúng quy tắc, tồn kho (`on_hand`, `reserved`, `stock_movements`) nhất quán 100%, chuyển sai trạng thái trả `409 Conflict`.

- **Task 10 — Backend Real-time Gateway (Socket.IO)**
  - **Phạm vi**: `/backend`
  - **Nội dung**: Cài đặt NestJS WebSocketGateway (Socket.IO) xác thực JWT khi kết nối, tự động join room `branch:{branchId}` / `branch:all` / `user:{userId}`, phát các sự kiện `delivery.created`, `delivery.status_updated`, `inventory.updated` từ service sau khi transaction DB commit thành công.
  - **Hoàn thành khi**: Client kết nối Socket.IO nhận được event ngay lập tức khi có đơn mới hoặc đơn đổi trạng thái đúng chi nhánh mình quản lý, không nhận nhầm sự kiện chi nhánh khác.

- **Task 11 — Frontend Điều phối Đơn giao hàng Real-time**
  - **Phạm vi**: `/frontend`
  - **Nội dung**: Trang danh sách & chi tiết đơn giao hàng (lọc theo trạng thái/chi nhánh), form tạo đơn chọn sản phẩm/lô, gán nhân viên, các nút chuyển trạng thái động theo State Machine & quyền, timeline hiển thị `delivery_status_histories`, tích hợp Socket.IO tự cập nhật bảng đơn và hiển thị toast thông báo theo thời gian thực.
  - **Hoàn thành khi**: Mở 2 tab trình duyệt (Quản lý kho và Điều phối), đổi trạng thái đơn ở tab này thì tab kia tự động cập nhật trạng thái & timeline ngay lập tức không cần tải lại trang.

#### Nhóm E: Xuất báo cáo lớn qua RabbitMQ (Khó)

- **Task 12 — Backend Hệ thống Xuất báo cáo chạy nền (RabbitMQ Producer & Worker)**
  - **Phạm vi**: `/backend`
  - **Nội dung**: Tích hợp RabbitMQ (`docker compose --profile queue up -d rabbitmq`), API `POST /reports` tạo `report_jobs` và gửi message vào `report.export.queue`; viết worker consumer đọc dữ liệu theo batch/stream để tạo file `.xlsx` (ExcelJS) và `.pdf` (PDFKit/tương đương nhẹ), lưu file kết quả, cập nhật trạng thái job, phát sự kiện WebSocket `report.status_updated`, và cung cấp API `GET /reports/:id/download`.
  - **Hoàn thành khi**: Yêu cầu xuất báo cáo trả `202 Accepted` ngay lập tức, worker xử lý thành công tập dữ liệu lớn (ví dụ vài nghìn dòng) không gây nghẽn API, tải được file `.xlsx`/`.pdf` mở đọc bình thường.

- **Task 13 — Frontend Trang Báo cáo & Kiểm thử End-to-End Phase 1**
  - **Phạm vi**: `/frontend`, `/docs`
  - **Nội dung**: Dựng trang Báo cáo (chọn loại báo cáo, định dạng Excel/PDF, bộ lọc chi nhánh/ngày, bảng theo dõi trạng thái job cập nhật real-time, nút tải xuống); rà soát toàn bộ luồng E2E Phase 1 (Auth → Chi nhánh/Sản phẩm → Nhập lô → Tạo đơn → State Machine Real-time → Xuất báo cáo) và sửa lỗi phát sinh.
  - **Hoàn thành khi**: Toàn bộ kịch bản nghiệp vụ Phase 1 chạy trơn tru từ đầu đến cuối trên môi trường dev.

---

### Phase 2 — Hạ tầng & Vận hành (Triển khai sau khi Phase 1 chạy ổn định)

- **Task 14 — Đóng gói Docker Multi-stage, Mạng nội bộ tách biệt & Nginx Reverse Proxy**
  - **Phạm vi**: `/infra`, `/backend/Dockerfile`, `/frontend/Dockerfile`, `docker-compose.prod.yml`
  - **Nội dung**: Viết multi-stage Dockerfile tối ưu dung lượng cho Frontend (build tĩnh phục vụ qua Nginx), Backend API và Backend Worker; tách mạng Docker (`public_net` cho Nginx, `internal_net` cho API/Worker/Postgres/Redis/RabbitMQ — không expose port DB/Redis/RabbitMQ ra ngoài); cấu hình Nginx reverse proxy cho `/api`, `/` và WebSocket `/socket.io/`.
  - **Hoàn thành khi**: Dựng toàn hệ thống bằng Docker Compose production, chỉ mở cổng HTTP qua Nginx, toàn bộ Web + API + Socket.IO + Worker hoạt động bình thường.

- **Task 15 — Monitoring Stack (Prometheus, Grafana, Node Exporter, cAdvisor)**
  - **Phạm vi**: `/infra/monitoring`, `/backend`
  - **Nội dung**: Expose `/metrics` trên NestJS (request count, latency, HTTP 4xx/5xx error rate); bật Prometheus plugin của RabbitMQ (queue backlog); dựng Prometheus, Node Exporter, cAdvisor và Grafana với dashboard provisioned theo dõi CPU/RAM từng container, RabbitMQ queue backlog và tỷ lệ lỗi API.
  - **Hoàn thành khi**: Truy cập Grafana hiển thị đầy đủ biểu đồ tài nguyên container, tốc độ/tỷ lệ lỗi API và độ dài hàng đợi RabbitMQ theo thời gian thực.

- **Task 16 — CI/CD GitHub Actions (Build, Tag, Deploy & Rollback)**
  - **Phạm vi**: `/.github/workflows`, `/infra`
  - **Nội dung**: Tạo workflow CI (lint, typecheck, test), workflow CD build & push Docker images gắn tag theo SHA/release tag lên registry, deploy tự động bằng image tag chỉ định, và workflow `rollback.yml` cho phép chọn lại image tag trước đó để khôi phục nhanh.
  - **Hoàn thành khi**: Push code kích hoạt pipeline build/test xanh, tạo image đúng tag, có kịch bản deploy và rollback theo tag kiểm chứng rõ ràng.
