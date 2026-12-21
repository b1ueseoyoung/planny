#!/usr/bin/env bash
# Planny PostgreSQL 19 복구 및 무결성 검증 스크립트
# 사용 예:
#   1) 운영 DB를 건드리지 않고 임시 DB에 복구 검증:
#      ./deploy/scripts/restore-db.sh --verify-temp deploy/backups/planny-20261221T000000Z.dump
#   2) 실제 운영 DB 복구 (Spring 컨테이너를 잠시 멈춘 뒤 복구):
#      ./deploy/scripts/restore-db.sh --replace-prod deploy/backups/planny-20261221T000000Z.dump --confirm

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="${ENV_FILE:-${ROOT_DIR}/deploy/.env.prod}"
COMPOSE_FILE="${COMPOSE_FILE:-${ROOT_DIR}/deploy/compose.prod.yaml}"

MODE=""
DUMP_FILE=""
CONFIRMED="false"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --verify-temp)
      MODE="verify-temp"
      DUMP_FILE="${2:-}"
      shift 2
      ;;
    --replace-prod)
      MODE="replace-prod"
      DUMP_FILE="${2:-}"
      shift 2
      ;;
    --confirm)
      CONFIRMED="true"
      shift
      ;;
    *)
      echo "사용법: $0 (--verify-temp <dump> | --replace-prod <dump> --confirm)" >&2
      exit 2
      ;;
  esac
done

if [[ -z "${MODE}" || -z "${DUMP_FILE}" ]]; then
  echo "사용법: $0 (--verify-temp <dump> | --replace-prod <dump> --confirm)" >&2
  exit 2
fi

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "오류: 환경 파일이 없습니다: ${ENV_FILE}" >&2
  exit 1
fi

if [[ ! -f "${DUMP_FILE}" ]]; then
  echo "오류: 백업 파일이 없습니다: ${DUMP_FILE}" >&2
  exit 1
fi

if [[ -f "${DUMP_FILE}.sha256" ]]; then
  echo "[restore] SHA-256 체크섬을 검증합니다..."
  sha256sum -c "${DUMP_FILE}.sha256"
fi

set -a
# shellcheck source=/dev/null
source "${ENV_FILE}"
set +a

POSTGRES_USER="${POSTGRES_USER:-planny}"
POSTGRES_DB="${POSTGRES_DB:-planny}"

compose() {
  docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" "$@"
}

if [[ "${MODE}" == "verify-temp" ]]; then
  TEMP_DB="planny_restore_check_$(date -u +%Y%m%d%H%M%S)"
  cleanup_temp() {
    compose exec -T postgres psql -U "${POSTGRES_USER}" -d postgres -v ON_ERROR_STOP=1 \
      -c "DROP DATABASE IF EXISTS \"${TEMP_DB}\";" >/dev/null 2>&1 || true
  }
  trap cleanup_temp EXIT

  echo "[verify] 임시 DB(${TEMP_DB})를 만들고 백업을 복구합니다..."
  compose exec -T postgres psql -U "${POSTGRES_USER}" -d postgres -v ON_ERROR_STOP=1 \
    -c "CREATE DATABASE \"${TEMP_DB}\";"

  compose exec -T postgres pg_restore -U "${POSTGRES_USER}" -d "${TEMP_DB}" --no-owner --no-privileges --exit-on-error \
    < "${DUMP_FILE}"

  echo "[verify] 주요 테이블과 Flyway 이력을 확인합니다..."
  compose exec -T postgres psql -U "${POSTGRES_USER}" -d "${TEMP_DB}" -v ON_ERROR_STOP=1 \
    -c "SELECT version, description, success FROM flyway_schema_history ORDER BY installed_rank;" \
    -c "SELECT 'users' AS tbl, count(*) FROM users UNION ALL SELECT 'calendar_events', count(*) FROM calendar_events UNION ALL SELECT 'transactions', count(*) FROM transactions;"

  echo "[verify] 백업 복구 검증이 성공했습니다! 임시 DB를 정리합니다."
  exit 0
fi

if [[ "${MODE}" == "replace-prod" ]]; then
  if [[ "${CONFIRMED}" != "true" ]]; then
    echo "오류: 운영 DB를 덮어쓰려면 --confirm 플래그를 함께 넘겨야 합니다." >&2
    exit 2
  fi

  echo "[restore] Spring 서버를 일시 중지합니다..."
  compose stop server

  echo "[restore] 운영 DB(${POSTGRES_DB})를 백업으로 복구합니다..."
  compose exec -T postgres pg_restore -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" \
    --clean --if-exists --no-owner --no-privileges --single-transaction --exit-on-error \
    < "${DUMP_FILE}"

  echo "[restore] Spring 서버를 다시 시작합니다..."
  compose start server
  echo "[restore] 복구 완료. /actuator/health/readiness 상태를 확인하세요."
fi
