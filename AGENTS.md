# AI Working Rules

## References

- Problem statement & fixed scope: `docs/spec.md`
- Architecture, DB schema, API & task checklist: `docs/plan.md`
- Do not modify `docs/spec.md` without approval.

## Directory Structure

- `/frontend`: React + Vite + TypeScript + Tailwind CSS + Socket.IO client
- `/backend`: NestJS (TypeScript), Prisma (PostgreSQL), Redis, RabbitMQ worker, Socket.IO
- `/infra`: Docker files, Nginx, monitoring config (Phase 2)
- `/docs`: `spec.md`, `plan.md`

## Run & Verify Commands

- Minimal dev infra: `docker compose -f docker-compose.yml up -d postgres redis`
- Start RabbitMQ (Task 12+): `docker compose -f docker-compose.yml --profile queue up -d rabbitmq`
- Backend dev: `cd backend && npm run start:dev`
- Frontend dev: `cd frontend && npm run dev`
- Backend verify (run after code changes): `cd backend && npm run build && npm test` (and `npx prisma generate` / `migrate` on schema changes)
- Frontend verify (run after code changes): `cd frontend && npm run build`

## Mandatory Rules

1. **Scope:** Only implement the single assigned task from `docs/plan.md`. Do not modify/delete unrelated files or jump ahead to the next task.
2. **Tech stack:** Do not change the stack, add a mobile app, or install heavy dependencies without asking first.
3. **Database & Anti-negative stock:** Use Prisma + PostgreSQL. All stock deduction, reservation, and restock operations must run inside a transaction, lock rows with `ORDER BY id ASC ... FOR UPDATE`, and always write to `stock_movements`. Do not modify existing migrations that have already been applied.
4. **Business logic & Authorization:** Follow the `/api/v1` base path. Enforce RBAC and `branch_id` scoping for non-`ADMIN` accounts. Invalid delivery order state transitions must return `409 Conflict`.
5. **Security & Clean code:** Never hardcode secrets or passwords (use environment variables + `.env.example`). Keep code clean with no unnecessary comments.
6. **Completion report:** Briefly list created/modified files, verification commands executed, and their results.
