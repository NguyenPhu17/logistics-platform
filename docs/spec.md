# Project: Multi-Branch Warehouse Management & Real-Time Delivery Platform (Logistics)

## 1. Objective

A web platform for managing multiple warehouse branches, tracking stock imports, exports, and balances by batch and expiration date, dispatching delivery orders in real time, and exporting large reports in the background.

## 2. Fixed Tech Stack (Do Not Change Without Approval)

- Frontend: Web React + TypeScript + Tailwind CSS (Vite)
- Backend: NestJS (TypeScript)
- Database: PostgreSQL
- Cache: Redis
- Message Broker: RabbitMQ
- Real-time: WebSocket (Socket.IO) or SSE
- DevOps (Phase 2): Docker, Docker Compose (or K3s), GitHub Actions, Nginx, Prometheus, Grafana, Node Exporter, cAdvisor

## 3. Scope & Implementation Order

- Phase 1 (Web MVP - build first):
  - Basic authentication & role-based authorization (Admin, Warehouse Manager, Dispatcher/Delivery Staff)
  - Warehouse Branch, Product, and Batch management (batch number, import date, expiration date, stock quantity)
  - Batch-based stock import/export with DB transactions / row locking to prevent negative stock
  - Delivery state machine (`PENDING -> PICKING -> SHIPPING -> DELIVERED / FAILED`) + real-time updates
  - Large Excel/PDF report exports via background queue (RabbitMQ worker)
- Phase 2 (Infrastructure & Operations - build right after Phase 1 runs stably end-to-end):
  - Multi-stage Dockerfile packaging, isolated internal network, Nginx reverse proxy
  - Monitoring: Prometheus, Grafana, Node Exporter, cAdvisor (container CPU/RAM, queue backlog, API error rate)
  - GitHub Actions build/tag/deploy/rollback by image tag

## 4. Out of Scope

- Mobile apps (iOS/Android/React Native)
- Payments and third-party shipping carrier integrations
