# Project: Nền tảng Quản lý Kho Vận Đa chi nhánh & Giao hàng Real-time (Logistics)

## 1. Mục tiêu

Hệ thống web quản lý nhiều chi nhánh kho, theo dõi nhập–xuất–tồn theo từng lô hàng & hạn sử dụng, điều phối đơn giao hàng thời gian thực và xuất báo cáo lớn chạy nền.

## 2. Công nghệ cố định (không tự ý đổi)

- Frontend: Web React + TypeScript + Tailwind CSS (Vite)
- Backend: NestJS (TypeScript)
- Database: PostgreSQL
- Cache: Redis
- Message Broker: RabbitMQ
- Real-time: WebSocket (Socket.IO) hoặc SSE
- DevOps (Phase 2): Docker, Docker Compose (hoặc K3s), GitHub Actions, Nginx, Prometheus, Grafana, Node Exporter, cAdvisor

## 3. Phạm vi & thứ tự làm

- Phase 1 (MVP Web - làm trước):
  - Xác thực & phân quyền cơ bản (Admin, Quản lý kho, Nhân viên điều phối/Giao hàng)
  - Quản lý Chi nhánh kho, Sản phẩm và Lô hàng (số lô, ngày nhập, hạn sử dụng, số lượng tồn)
  - Nhập–xuất kho theo lô với DB transaction / locking chống âm kho
  - State machine giao hàng (`PENDING -> PICKING -> SHIPPING -> DELIVERED / FAILED`) + cập nhật real-time
  - Xuất báo cáo Excel/PDF lớn qua background queue (RabbitMQ worker)
- Phase 2 (Hạ tầng & vận hành - làm ngay sau khi Phase 1 chạy ổn end-to-end):
  - Đóng gói multi-stage Dockerfile, mạng nội bộ tách biệt, Nginx reverse proxy
  - Monitoring: Prometheus, Grafana, Node Exporter, cAdvisor (CPU/RAM container, queue backlog, tỷ lệ lỗi API)
  - GitHub Actions build/tag/deploy/rollback theo image tag

## 4. Không làm (Out of scope)

- App mobile (iOS/Android/React Native)
- Thanh toán, tích hợp hãng vận chuyển bên thứ 3
