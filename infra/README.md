# Infrastructure & CI/CD Guide

## 1. GitHub Container Registry Images

`cd.yml` builds and pushes three images to `ghcr.io/<owner>/<repo>` (lowercased):

- `logistics-backend` (`backend/Dockerfile`, target `runtime`)
- `logistics-migrator` (`backend/Dockerfile`, target `migrator`)
- `logistics-frontend` (`frontend/Dockerfile`)

Tagging policy:
- Push to `main`: `sha-<7-char-sha>` (primary) and `latest`
- Push git tag `v*.*.*`: `vX.Y.Z` (primary) and `sha-<7-char-sha>`
- Manual `workflow_dispatch`: `sha-<7-char-sha>`

## 2. GitHub Environment & Secrets

Create a GitHub Environment named `production` and configure:

| Name | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `DEPLOY_HOST` | Secret | Yes (for SSH deploy) | Target VPS hostname or IP |
| `DEPLOY_USER` | Secret | Yes (for SSH deploy) | SSH username on target host |
| `DEPLOY_SSH_KEY` | Secret | Yes (for SSH deploy) | Private SSH key matching server `authorized_keys` |
| `DEPLOY_PATH` | Secret | Yes (for SSH deploy) | Directory containing `.env.prod` on target host |
| `DEPLOY_PORT` | Secret | No | SSH port (default: `22`) |
| `GHCR_USERNAME` | Secret | No | Username for pulling private GHCR images on server |
| `GHCR_READ_TOKEN` | Secret | No | GitHub PAT (`read:packages`) for private GHCR pull |
| `VITE_API_BASE_URL` | Variable | No | Frontend API base URL (default: `/api/v1`) |
| `VITE_SOCKET_URL` | Variable | No | Frontend Socket.IO URL (default: empty/same-origin) |

If `DEPLOY_HOST` is not set, `cd.yml` still builds and pushes images and explicitly skips the SSH deployment step.

## 3. Server Setup

1. Install Docker Engine with the Compose plugin.
2. Create `DEPLOY_PATH`, copy `.env.prod.example` to `.env.prod`, and fill in production secrets plus GHCR image names (`BACKEND_IMAGE`, `BACKEND_MIGRATOR_IMAGE`, `FRONTEND_IMAGE`).
3. Ensure `infra/scripts/deploy.sh` and `infra/scripts/rollback.sh` are executable (`chmod +x`).

## 4. Workflows & Manual Operations

- **CI (`.github/workflows/ci.yml`)**: Runs on push/PR to `main` — backend Prisma validate/generate, typecheck, build, unit tests; frontend typecheck/build; Docker Compose validation, `bash -n`, and Buildx smoke builds (no push).
- **CD (`.github/workflows/cd.yml`)**: Runs on push to `main`, release tags `v*.*.*`, or manual dispatch — builds & pushes tagged images to GHCR, syncs `docker-compose.prod.yml`, `docker-compose.monitoring.yml`, and `infra/`, and runs `infra/scripts/deploy.sh <image_tag>`.
- **Rollback (`.github/workflows/rollback.yml`)**: Manual `workflow_dispatch` taking `image_tag` (required) and `reason` (optional) — validates the tag, checks it exists in GHCR, and runs `infra/scripts/rollback.sh <image_tag>`.

### Local / CLI usage

```bash
# Deploy a tagged release (add --no-pull for local-only images)
./infra/scripts/deploy.sh sha-abc1234 --env-file .env.prod

# Roll back to a specific tag (or omit the tag to pick the previous entry in .deploy-history)
./infra/scripts/rollback.sh sha-prev123 --env-file .env.prod --reason "regression in API"
./infra/scripts/rollback.sh --no-pull
```

> **Database safety note:** `rollback.sh` checks that `postgres`, `redis`, and `rabbitmq` are healthy and only switches `backend-api`, `backend-worker`, `frontend`, and `nginx` (`--no-build --no-deps`). It never deletes volumes or re-runs `migrate`, because Prisma migrations are forward-only. Plan schema changes to be backward-compatible across adjacent releases.
>
> **Deploy history:** Successful deploys and rollbacks are logged in `.deploy-history` (gitignored).
