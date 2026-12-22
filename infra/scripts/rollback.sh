#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
COMPOSE_FILE="${PROJECT_ROOT}/docker-compose.prod.yml"
ENV_FILE="${PROJECT_ROOT}/.env.prod"
HISTORY_FILE="${PROJECT_ROOT}/.deploy-history"
HEALTH_TIMEOUT=120
NO_PULL=false
REASON=""
TARGET_TAG=""

usage() {
  cat <<'EOF'
Usage: rollback.sh [target_tag] [options]

Roll back application containers (backend-api, backend-worker, frontend, nginx)
to a previous image tag without re-running database migrations or touching volumes.
If target_tag is omitted, the most recent different tag from deploy history is used.

Options:
  --no-pull                 Skip pulling images from the registry (use local images)
  --env-file <path>         Path to env file (default: .env.prod)
  --history-file <path>     Path to deploy history file (default: .deploy-history)
  --timeout <seconds>       Healthcheck timeout in seconds (default: 120)
  --reason <text>           Optional reason recorded in deploy history
  --reason-b64 <base64>     Base64-encoded reason recorded in deploy history
  -h, --help                Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --no-pull)
      NO_PULL=true
      shift
      ;;
    --env-file)
      [[ $# -ge 2 ]] || { echo "Error: --env-file requires a value" >&2; exit 1; }
      ENV_FILE="$2"
      shift 2
      ;;
    --env-file=*)
      ENV_FILE="${1#*=}"
      shift
      ;;
    --history-file)
      [[ $# -ge 2 ]] || { echo "Error: --history-file requires a value" >&2; exit 1; }
      HISTORY_FILE="$2"
      shift 2
      ;;
    --history-file=*)
      HISTORY_FILE="${1#*=}"
      shift
      ;;
    --timeout)
      [[ $# -ge 2 ]] || { echo "Error: --timeout requires a value" >&2; exit 1; }
      HEALTH_TIMEOUT="$2"
      shift 2
      ;;
    --timeout=*)
      HEALTH_TIMEOUT="${1#*=}"
      shift
      ;;
    --reason)
      [[ $# -ge 2 ]] || { echo "Error: --reason requires a value" >&2; exit 1; }
      REASON="$2"
      shift 2
      ;;
    --reason=*)
      REASON="${1#*=}"
      shift
      ;;
    --reason-b64)
      [[ $# -ge 2 ]] || { echo "Error: --reason-b64 requires a value" >&2; exit 1; }
      REASON="$(printf '%s' "$2" | base64 -d)"
      shift 2
      ;;
    --reason-b64=*)
      REASON="$(printf '%s' "${1#*=}" | base64 -d)"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    -*)
      echo "Error: Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
    *)
      if [[ -n "${TARGET_TAG}" ]]; then
        echo "Error: Unexpected extra argument: $1" >&2
        usage >&2
        exit 1
      fi
      TARGET_TAG="$1"
      shift
      ;;
  esac
done

if [[ ! "${HEALTH_TIMEOUT}" =~ ^[0-9]+$ ]] || (( HEALTH_TIMEOUT <= 0 )); then
  echo "Error: Invalid --timeout '${HEALTH_TIMEOUT}'. Must be a positive integer." >&2
  exit 1
fi

if [[ ! -f "${COMPOSE_FILE}" ]]; then
  echo "Error: Compose file not found: ${COMPOSE_FILE}" >&2
  exit 1
fi

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "Error: Env file not found: ${ENV_FILE}" >&2
  exit 1
fi

read_env_var() {
  local key="$1"
  local file="$2"
  local line value
  line="$(grep -E "^[[:space:]]*(export[[:space:]]+)?${key}=" "${file}" | tail -n 1 || true)"
  [[ -z "${line}" ]] && return 0
  value="${line#*=}"
  value="${value%$'\r'}"
  if [[ "${value}" =~ ^\"(.*)\"$ ]]; then
    value="${BASH_REMATCH[1]}"
  elif [[ "${value}" =~ ^\'(.*)\'$ ]]; then
    value="${BASH_REMATCH[1]}"
  fi
  printf '%s' "${value}"
}

APP_HTTP_PORT="${APP_HTTP_PORT:-$(read_env_var APP_HTTP_PORT "${ENV_FILE}")}"
APP_HTTP_PORT="${APP_HTTP_PORT:-80}"
BACKEND_IMAGE="${BACKEND_IMAGE:-$(read_env_var BACKEND_IMAGE "${ENV_FILE}")}"
BACKEND_IMAGE="${BACKEND_IMAGE:-logistics-backend}"
BACKEND_MIGRATOR_IMAGE="${BACKEND_MIGRATOR_IMAGE:-$(read_env_var BACKEND_MIGRATOR_IMAGE "${ENV_FILE}")}"
BACKEND_MIGRATOR_IMAGE="${BACKEND_MIGRATOR_IMAGE:-logistics-migrator}"
FRONTEND_IMAGE="${FRONTEND_IMAGE:-$(read_env_var FRONTEND_IMAGE "${ENV_FILE}")}"
FRONTEND_IMAGE="${FRONTEND_IMAGE:-logistics-frontend}"

compose() {
  local args=(-f "${COMPOSE_FILE}" --env-file "${ENV_FILE}")
  if [[ -n "${COMPOSE_PROJECT_NAME:-}" ]]; then
    args=(-p "${COMPOSE_PROJECT_NAME}" "${args[@]}")
  fi
  docker compose "${args[@]}" "$@"
}

extract_tag() {
  local image_ref="$1"
  local tail="${image_ref##*/}"
  if [[ "${tail}" == *:* ]]; then
    printf '%s' "${tail##*:}"
  fi
}

get_service_image() {
  local service="$1"
  local cid
  cid="$(compose ps -q "${service}" 2>/dev/null || true)"
  [[ -z "${cid}" ]] && return 0
  docker inspect --format '{{.Config.Image}}' "${cid}" 2>/dev/null || true
}

get_service_health() {
  local service="$1"
  local cid
  cid="$(compose ps -q "${service}" 2>/dev/null || true)"
  [[ -z "${cid}" ]] && { printf 'missing'; return 0; }
  docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "${cid}" 2>/dev/null || printf 'unknown'
}

wait_for_service_healthy() {
  local service="$1"
  local deadline=$(( $(date +%s) + HEALTH_TIMEOUT ))
  local status
  while true; do
    status="$(get_service_health "${service}")"
    if [[ "${status}" == "healthy" ]]; then
      return 0
    fi
    if [[ "${status}" == "running" ]]; then
      local cid has_hc
      cid="$(compose ps -q "${service}" 2>/dev/null || true)"
      has_hc="$(docker inspect --format '{{if .State.Health}}yes{{else}}no{{end}}' "${cid}" 2>/dev/null || printf 'no')"
      if [[ "${has_hc}" == "no" ]]; then
        return 0
      fi
    fi
    if (( $(date +%s) >= deadline )); then
      echo "Error: Timed out waiting for service '${service}' to become healthy (last status: ${status})." >&2
      return 1
    fi
    sleep 2
  done
}

http_get_ok() {
  local url="$1"
  if command -v curl >/dev/null 2>&1; then
    curl -fsS --max-time 5 "${url}" >/dev/null 2>&1
  elif command -v wget >/dev/null 2>&1; then
    wget -qO- -T 5 "${url}" >/dev/null 2>&1
  else
    echo "Error: Neither curl nor wget is available for healthcheck." >&2
    exit 1
  fi
}

wait_for_http_health() {
  local url="http://127.0.0.1:${APP_HTTP_PORT}/api/v1/health"
  local deadline=$(( $(date +%s) + HEALTH_TIMEOUT ))
  echo "Waiting for healthcheck ${url} (timeout: ${HEALTH_TIMEOUT}s)..."
  while true; do
    if http_get_ok "${url}"; then
      echo "Healthcheck passed: ${url} returned 200 OK."
      return 0
    fi
    if (( $(date +%s) >= deadline )); then
      echo "Error: Healthcheck timed out after ${HEALTH_TIMEOUT}s: ${url}" >&2
      return 1
    fi
    sleep 2
  done
}

dump_diagnostics() {
  echo "--- Container status ---" >&2
  compose ps >&2 || true
  echo "--- Recent container logs ---" >&2
  compose logs --tail=60 "$@" >&2 || true
}

sanitize_field() {
  printf '%s' "$1" | tr '\r\n|' '   ' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//'
}

append_history() {
  local action="$1"
  local tag="$2"
  local prev="$3"
  local note="$4"
  local ts
  ts="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
  mkdir -p "$(dirname "${HISTORY_FILE}")"
  printf '%s | %s | %s | prev=%s | reason=%s\n' \
    "${ts}" "${action}" "${tag}" "${prev:-none}" "$(sanitize_field "${note}")" \
    >> "${HISTORY_FILE}"
}

resolve_previous_tag() {
  local current_tag="$1"
  [[ -f "${HISTORY_FILE}" ]] || return 0
  local lines=()
  local line tag idx
  while IFS= read -r line || [[ -n "${line}" ]]; do
    [[ -z "${line// }" ]] && continue
    lines+=("${line}")
  done < "${HISTORY_FILE}"

  for (( idx=${#lines[@]}-1; idx>=0; idx-- )); do
    tag="$(printf '%s' "${lines[$idx]}" | awk -F'|' '{gsub(/^[ \t]+|[ \t]+$/, "", $3); print $3}')"
    if [[ -n "${tag}" && "${tag}" =~ ^[a-zA-Z0-9._-]+$ && "${tag}" != "${current_tag}" ]]; then
      printf '%s' "${tag}"
      return 0
    fi
  done
}

verify_running_tags() {
  local expected="$1"
  local svc img actual_tag failed=0
  for svc in backend-api backend-worker frontend; do
    img="$(get_service_image "${svc}")"
    actual_tag="$(extract_tag "${img}")"
    if [[ "${actual_tag}" != "${expected}" ]]; then
      echo "Error: Service '${svc}' is running image '${img}' (expected tag '${expected}')." >&2
      failed=1
    else
      echo "Verified ${svc}: ${img}"
    fi
  done
  return "${failed}"
}

CURRENT_IMAGE="$(get_service_image backend-api)"
CURRENT_TAG="$(extract_tag "${CURRENT_IMAGE}")"

if [[ -z "${TARGET_TAG}" ]]; then
  TARGET_TAG="$(resolve_previous_tag "${CURRENT_TAG}")"
  if [[ -z "${TARGET_TAG}" ]]; then
    echo "Error: No target_tag provided and no previous tag found in '${HISTORY_FILE}'." >&2
    exit 1
  fi
  echo "Resolved previous tag from deploy history: '${TARGET_TAG}'"
fi

if [[ ! "${TARGET_TAG}" =~ ^[a-zA-Z0-9._-]+$ ]]; then
  echo "Error: Invalid target_tag '${TARGET_TAG}'. Allowed characters: a-z A-Z 0-9 . _ -" >&2
  exit 1
fi

export IMAGE_TAG="${TARGET_TAG}"
export BACKEND_IMAGE BACKEND_MIGRATOR_IMAGE FRONTEND_IMAGE

echo "Rolling back application services to tag '${TARGET_TAG}' (current tag: '${CURRENT_TAG:-none}')"
echo "  backend-api / backend-worker : ${BACKEND_IMAGE}:${TARGET_TAG}"
echo "  frontend                     : ${FRONTEND_IMAGE}:${TARGET_TAG}"
echo "  migrate                      : SKIPPED (Prisma migrations are forward-only)"

echo "Verifying core infrastructure services (postgres, redis, rabbitmq) are healthy..."
for infra_svc in postgres redis rabbitmq; do
  status="$(get_service_health "${infra_svc}")"
  if [[ "${status}" != "healthy" ]]; then
    echo "Error: Core service '${infra_svc}' is not healthy (status: ${status}). Aborting rollback." >&2
    dump_diagnostics postgres redis rabbitmq
    exit 1
  fi
  echo "Confirmed ${infra_svc} is healthy."
done

if [[ "${NO_PULL}" == "false" ]]; then
  echo "Pulling target application images..."
  compose pull backend-api backend-worker frontend
else
  echo "Skipping image pull (--no-pull)."
fi

NGINX_WAS_RUNNING=false
if [[ "$(get_service_health nginx)" == "healthy" || "$(get_service_health nginx)" == "running" ]]; then
  NGINX_WAS_RUNNING=true
fi

echo "Switching application containers (backend-api, backend-worker, frontend) with --no-build --no-deps..."
compose up -d --no-build --no-deps backend-api backend-worker frontend

for app_svc in backend-api frontend; do
  if ! wait_for_service_healthy "${app_svc}"; then
    dump_diagnostics backend-api backend-worker frontend
    exit 1
  fi
done

echo "Ensuring nginx reverse proxy is up and synced..."
compose up -d --no-build --no-deps nginx
if [[ "${NGINX_WAS_RUNNING}" == "true" ]]; then
  compose exec -T nginx nginx -s reload >/dev/null 2>&1 || compose restart nginx
fi

if ! wait_for_service_healthy nginx || ! wait_for_http_health; then
  dump_diagnostics backend-api backend-worker frontend nginx
  exit 1
fi

if ! verify_running_tags "${TARGET_TAG}"; then
  dump_diagnostics backend-api backend-worker frontend
  exit 1
fi

append_history "rollback" "${TARGET_TAG}" "${CURRENT_TAG:-none}" "${REASON:-rollback}"
echo "Rollback completed successfully to tag '${TARGET_TAG}'."
