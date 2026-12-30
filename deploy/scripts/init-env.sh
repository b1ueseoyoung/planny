#!/usr/bin/env bash
# Planny 운영 환경 변수 파일(deploy/.env.prod) 자동 생성 스크립트
# - DB 비밀번호, BFF 공유 비밀키, ES256(P-256) JWT 서명 키(JWKS)를 안전하게 생성합니다.
# - 생성된 비밀값은 화면(stdout/stderr)에 출력하지 않으며, 파일 권한은 600으로 저장합니다.
#
# 사용 예:
#   ./deploy/scripts/init-env.sh
#   ./deploy/scripts/init-env.sh --output /tmp/test.env --force

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
OUTPUT_FILE="${DEPLOY_DIR}/.env.prod"
FORCE="false"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --force)
      FORCE="true"
      shift
      ;;
    --output)
      if [[ $# -lt 2 || -z "${2}" ]]; then
        echo "오류: --output 뒤에 파일 경로를 입력해 주세요." >&2
        exit 2
      fi
      OUTPUT_FILE="$2"
      shift 2
      ;;
    -h|--help)
      cat <<'EOF'
사용법: ./deploy/scripts/init-env.sh [--output <경로>] [--force]

옵션:
  --output <경로>  생성할 환경 변수 파일 경로 (기본값: deploy/.env.prod)
  --force          이미 파일이 있어도 덮어쓰기

환경 변수로 미리 값을 넣으면 질문 없이 비대화형으로 실행됩니다:
  WEB_DOMAIN, API_DOMAIN, ACME_EMAIL, OPENAI_API_KEY (선택)
EOF
      exit 0
      ;;
    *)
      echo "오류: 알 수 없는 옵션입니다: $1" >&2
      exit 2
      ;;
  esac
done

if [[ -e "${OUTPUT_FILE}" && "${FORCE}" != "true" ]]; then
  echo "오류: ${OUTPUT_FILE} 파일이 이미 존재합니다. 덮어쓰려면 --force 옵션을 사용해 주세요." >&2
  exit 1
fi

if ! command -v openssl >/dev/null 2>&1; then
  echo "오류: openssl 명령을 찾을 수 없습니다. (sudo apt-get install -y openssl)" >&2
  exit 1
fi

prompt_required() {
  local var_name="$1"
  local prompt_text="$2"
  local current="${!var_name-}"
  while [[ -z "${current}" ]]; do
    read -r -p "${prompt_text}: " current
    current="$(printf '%s' "${current}" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
  done
  printf -v "${var_name}" '%s' "${current}"
}

WEB_DOMAIN="${WEB_DOMAIN-}"
API_DOMAIN="${API_DOMAIN-}"
ACME_EMAIL="${ACME_EMAIL-}"

prompt_required WEB_DOMAIN "웹 도메인 (예: planny.duckdns.org 또는 planny.example.com)"
prompt_required API_DOMAIN "API 도메인 (예: api-planny.duckdns.org 또는 api.example.com)"
prompt_required ACME_EMAIL "HTTPS 인증서 알림 이메일 (ACME_EMAIL)"

if [[ -z "${OPENAI_API_KEY+x}" ]]; then
  if [[ -t 0 ]]; then
    read -r -s -p "OpenAI API 키 (선택, 건너뛰려면 Enter): " OPENAI_API_KEY
    echo ""
  else
    OPENAI_API_KEY=""
  fi
fi

# 프로토콜 접두사가 실수로 들어온 경우 제거해 Caddyfile 변수 형식에 맞춘다
WEB_DOMAIN="${WEB_DOMAIN#https://}"
WEB_DOMAIN="${WEB_DOMAIN#http://}"
WEB_DOMAIN="${WEB_DOMAIN%/}"
API_DOMAIN="${API_DOMAIN#https://}"
API_DOMAIN="${API_DOMAIN#http://}"
API_DOMAIN="${API_DOMAIN%/}"

generate_jwks() {
  local js_code='
const { generateKeyPairSync, randomUUID } = require("node:crypto");
const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const jwk = privateKey.export({ format: "jwk" });
const out = {
  keys: [
    {
      kty: jwk.kty,
      crv: jwk.crv,
      x: jwk.x,
      y: jwk.y,
      d: jwk.d,
      kid: randomUUID(),
      alg: "ES256",
      use: "sig",
    },
  ],
};
process.stdout.write(JSON.stringify(out));
'
  if command -v node >/dev/null 2>&1; then
    node -e "${js_code}"
  elif command -v docker >/dev/null 2>&1; then
    docker run --rm node:22-alpine node -e "${js_code}"
  else
    echo "오류: ES256 JWT 키 생성을 위해 node 또는 docker가 필요합니다." >&2
    exit 1
  fi
}

POSTGRES_PASSWORD="planny_$(openssl rand -hex 24)"
BFF_SECRET="$(openssl rand -hex 32)"
JWT_KEYS="$(generate_jwks)"

if [[ -z "${JWT_KEYS}" || "${JWT_KEYS}" != '{"keys":['* ]]; then
  echo "오류: PLANNY_JWT_KEYS 생성에 실패했습니다." >&2
  exit 1
fi

mkdir -p "$(dirname "${OUTPUT_FILE}")"
umask 077
{
  printf '# Planny 운영 환경 변수 (자동 생성됨 — git에 절대 올리지 마세요)\n'
  printf '\n'
  printf '# 1) 도메인 및 Let'\''s Encrypt 인증서 알림 이메일\n'
  printf 'WEB_DOMAIN=%s\n' "${WEB_DOMAIN}"
  printf 'API_DOMAIN=%s\n' "${API_DOMAIN}"
  printf 'ACME_EMAIL=%s\n' "${ACME_EMAIL}"
  printf '\n'
  printf '# 2) Spring Boot 이미지\n'
  printf 'PLANNY_SERVER_IMAGE=ghcr.io/b1ueseoyoung/planny-server:latest\n'
  printf '\n'
  printf '# 3) PostgreSQL 19 접속 비밀값\n'
  printf 'POSTGRES_DB=planny\n'
  printf 'POSTGRES_USER=planny\n'
  printf 'POSTGRES_PASSWORD=%s\n' "${POSTGRES_PASSWORD}"
  printf '\n'
  printf '# 4) Spring JWT ES256 서명 키(JWKS JSON 한 줄)\n'
  printf 'PLANNY_JWT_KEYS=%s\n' "${JWT_KEYS}"
  printf '\n'
  printf '# 5) Next BFF <-> Spring 공유 비밀키\n'
  printf 'PLANNY_AUTH_RATE_LIMIT_BFF_SECRET=%s\n' "${BFF_SECRET}"
  printf '\n'
  printf '# 6) Spring이 X-Forwarded-For를 신뢰할 내부 프록시 대역\n'
  printf 'PLANNY_TRUSTED_PROXIES=172.16.0.0/12,10.0.0.0/8,192.168.0.0/16,127.0.0.1/32\n'
  printf '\n'
  printf '# 7) AI 예측 API 키 (비우면 규칙 기반 무료 동작)\n'
  printf 'OPENAI_API_KEY=%s\n' "${OPENAI_API_KEY}"
  printf 'OPENAI_MODEL=gpt-6-luna\n'
  printf 'GEMINI_API_KEY=\n'
  printf 'GEMINI_MODEL=\n'
  printf 'ANTHROPIC_API_KEY=\n'
  printf 'AI_PROVIDER=\n'
  printf 'AI_RATE_LIMIT_PER_MINUTE=20\n'
  printf 'AI_DAILY_LIMIT=1000\n'
} > "${OUTPUT_FILE}"
chmod 600 "${OUTPUT_FILE}"

echo "완료: ${OUTPUT_FILE} 파일을 생성했습니다 (권한 600)."
echo "다음 단계:"
echo "  docker compose --env-file deploy/.env.prod -f deploy/compose.prod.yaml up -d --build"
