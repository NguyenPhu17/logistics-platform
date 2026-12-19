# Quy tắc làm việc cho AI

## Nguồn tham chiếu

- Đề bài & phạm vi cố định: `docs/spec.md`
- Kiến trúc, DB schema, API & checklist task: `docs/plan.md`
- Không tự ý sửa `docs/spec.md`.

## Cấu trúc thư mục

- `/frontend`: React + Vite + TypeScript + Tailwind CSS + Socket.IO client
- `/backend`: NestJS (TypeScript), Prisma (PostgreSQL), Redis, RabbitMQ worker, Socket.IO
- `/infra`: File Docker, Nginx, cấu hình monitoring (Phase 2)
- `/docs`: `spec.md`, `plan.md`

## Lệnh vận hành & kiểm tra

- Hạ tầng dev tối giản: `docker compose -f docker-compose.yml up -d postgres redis`
- Bật RabbitMQ (khi tới Task 12+): `docker compose -f docker-compose.yml --profile queue up -d rabbitmq`
- Backend dev: `cd backend && npm run start:dev`
- Frontend dev: `cd frontend && npm run dev`
- Backend verify (chạy sau khi sửa code): `cd backend && npm run build && npm test` (và `npx prisma generate` / `migrate` khi đổi schema)
- Frontend verify (chạy sau khi sửa code): `cd frontend && npm run build`

## Quy tắc bắt buộc

1. **Phạm vi:** Chỉ làm đúng 1 task được giao trong `docs/plan.md`, không tự sửa/xóa file không liên quan, không tự làm sang task tiếp theo.
2. **Tech stack:** Không tự đổi stack, không thêm app mobile, không cài thêm thư viện nặng khi chưa hỏi.
3. **Database & Chống âm kho:** Dùng Prisma + PostgreSQL. Mọi thao tác trừ/giữ/hoàn tồn kho bắt buộc chạy trong transaction, khóa dòng theo `ORDER BY id ASC ... FOR UPDATE`, và luôn ghi `stock_movements`. Không tự sửa các file migration cũ đã chạy.
4. **Nghiệp vụ & Phân quyền:** Tuân thủ base path `/api/v1`, kiểm tra RBAC và phạm vi `branch_id` với tài khoản không phải `ADMIN`. Chuyển trạng thái đơn giao hàng sai State Machine phải trả `409 Conflict`.
5. **Bảo mật & Code sạch:** Không hardcode secret/mật khẩu (dùng biến môi trường + `.env.example`). Giữ code gọn, không viết comment thừa.
6. **Báo cáo sau khi xong:** Liệt kê ngắn gọn file đã tạo/sửa, lệnh đã chạy để kiểm chứng và kết quả.
