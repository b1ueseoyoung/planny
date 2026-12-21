#!/usr/bin/env bash
# Planny PostgreSQL 19 백업 스크립트
# 사용 예:
#   ./deploy/scripts/backup-db.sh
#   RETENTION_DAYS=30 BACKUP_DIR=/var/backups/planny ./deploy/scripts/backup-db.sh

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="${ENV_FILE:-${ROOT_DIR}/deploy/.env.prod}"
COMPOSE_FILE="${COMPOSE_FILE:-${ROOT_DIR}/deploy/compose.prod.yaml}"
BACKUP_DIR="${BACKUP_DIR:-${ROOT_DIR}/deploy/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "오류: 환경 파일이 없습니다: ${ENV_FILE}" >&2
  exit 1
fi

set -a
# shellcheck source=/dev/null
source "${ENV_FILE}"
set +a

POSTGRES_USER="${POSTGRES_USER:-planny}"
POSTGRES_DB="${POSTGRES_DB:-planny}"

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/planny-${TIMESTAMP}.dump"
TMP_FILE="${OUT_FILE}.tmp"

cleanup() {
  rm -f "${TMP_FILE}"
}
trap cleanup EXIT

echo "[backup] PostgreSQL 백업을 시작합니다: ${OUT_FILE}"
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" exec -T postgres \
  pg_dump -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" --format=custom --compress=9 --no-owner --no-privileges \
  > "${TMP_FILE}"

if [[ ! -s "${TMP_FILE}" ]]; then
  echo "오류: 백업 파일이 비어 있습니다." >&2
  exit 1
fi

mv "${TMP_FILE}" "${OUT_FILE}"
chmod 600 "${OUT_FILE}"
sha256sum "${OUT_FILE}" > "${OUT_FILE}.sha256"
chmod 600 "${OUT_FILE}.sha256"

echo "[backup] 완료: ${OUT_FILE} ($(du -h "${OUT_FILE}" | awk '{print $1}'))"

if [[ "${RETENTION_DAYS}" =~ ^[0-9]+$ ]] && [[ "${RETENTION_DAYS}" -gt 0 ]]; then
  find "${BACKUP_DIR}" -maxdepth 1 -type f \( -name 'planny-*.dump' -o -name 'planny-*.dump.sha256' \) \
    -mtime "+${RETENTION_DAYS}" -delete
  echo "[backup] ${RETENTION_DAYS}일 지난 이전 백업을 정리했습니다."
fi
