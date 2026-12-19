# Quy tắc làm việc cho AI

## Cấu trúc thư mục

- `/frontend`: Ứng dụng Web React + Vite + TypeScript + Tailwind CSS
- `/backend`: Ứng dụng NestJS (API + RabbitMQ worker)
- `/infra`: File Docker, Nginx, cấu hình monitoring (Phase 2)
- `/docs`: `spec.md` (đề bài) và `plan.md` (kế hoạch triển khai)

## Lệnh chạy project

- Hạ tầng dev (tối giản): `docker compose -f docker-compose.yml up -d postgres redis`
- Bật thêm queue khi cần: `docker compose -f docker-compose.yml up -d rabbitmq`
- Backend: `cd backend && npm run start:dev`
- Frontend: `cd frontend && npm run dev`

## Quy tắc bắt buộc

1. Chỉ làm đúng task được giao trong từng lượt, không tự sửa hoặc xóa file không liên quan.
2. Không tự đổi tech stack, không tự thêm app mobile, không cài thêm thư viện nặng khi chưa hỏi.
3. Nghiệp vụ trừ tồn kho bắt buộc dùng database transaction và locking để chống âm kho.
4. Giữ code gọn, không viết comment thừa.
5. Sau khi làm xong, liệt kê ngắn gọn các file đã tạo/sửa.
