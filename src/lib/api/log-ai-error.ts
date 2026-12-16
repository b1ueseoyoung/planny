// AI 호출 오류 로그 공통.
/** AI 호출 오류는 이름과 status만 남긴다. 메시지에 사용자 입력이나 AI 응답 조각이 들어갈 수 있어서다. */
export function logAiFailure(scope: string, error: unknown): void {
  const name = error instanceof Error ? error.name : typeof error;
  const status =
    typeof error === "object" && error !== null && "status" in error && typeof error.status === "number"
      ? ` status=${error.status}`
      : "";
  console.error(`[${scope}] AI 호출 실패: ${name}${status}`);
}
