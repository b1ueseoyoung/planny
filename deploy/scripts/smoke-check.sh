#!/usr/bin/env bash
# Planny 배포 후 HTTPS·인증·헬스체크 스모크 점검 스크립트
# 휴대폰 데이터망(테더링)이나 외부 컴퓨터에서 실행해 공개 접속을 확인합니다.
#
# 사용 예:
#   ./deploy/scripts/smoke-check.sh https://planny.example.com https://api.planny.example.com

set -euo pipefail

WEB_URL="${1:-}"
API_URL="${2:-}"

if [[ -z "${WEB_URL}" || -z "${API_URL}" ]]; then
  echo "사용법: $0 <https://웹도메인> <https://API도메인>" >&2
  exit 2
fi

WEB_URL="${WEB_URL%/}"
API_URL="${API_URL%/}"

if [[ "${WEB_URL}" != https://* || "${API_URL}" != https://* ]]; then
  echo "오류: 운영 배포 검증은 https:// 주소로 실행해야 합니다." >&2
  exit 2
fi

echo "[1/5] Spring 준비 상태(/actuator/health/readiness) 확인..."
READY_JSON="$(curl -fsS --max-time 10 "${API_URL}/actuator/health/readiness")"
echo "  응답: ${READY_JSON}"
echo "${READY_JSON}" | grep -q '"status":"UP"'

echo "[2/5] Spring 공개 JWKS(/.well-known/jwks.json) 확인..."
JWKS_JSON="$(curl -fsS --max-time 10 "${API_URL}/.well-known/jwks.json")"
echo "${JWKS_JSON}" | grep -q '"keys":\['
echo "${JWKS_JSON}" | grep -q '"crv":"P-256"'
echo "  ES256 공개 키 응답 정상"

echo "[3/5] Next 상태(/api/status) 확인..."
STATUS_JSON="$(curl -fsS --max-time 10 "${WEB_URL}/api/status")"
echo "  응답: ${STATUS_JSON}"
echo "${STATUS_JSON}" | grep -q '"serverConfigured":true'

echo "[4/5] Next /api/predict 미인증 차단(401) 확인..."
PREDICT_CODE="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 \
  -X POST -H 'Content-Type: application/json' \
  -d '{"input":"내일 점심 약속","date":"2026-12-21"}' \
  "${WEB_URL}/api/predict")"
if [[ "${PREDICT_CODE}" != "401" ]]; then
  echo "오류: 미인증 /api/predict가 401이 아니라 ${PREDICT_CODE}을 반환했습니다." >&2
  exit 1
fi
echo "  미인증 /api/predict → HTTP 401 정상 차단"

echo "[5/5] 보안 응답 헤더(HSTS) 확인..."
HEADERS="$(curl -fsSI --max-time 10 "${WEB_URL}/")"
echo "${HEADERS}" | grep -qi '^strict-transport-security:'
echo "  HTTPS + HSTS 헤더 정상"

echo "모든 배포 스모크 점검을 통과했습니다!"
