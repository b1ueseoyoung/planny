// 서버에 아직 반영하지 못한 변경을 기기에 보관하고, 연결이 돌아오면 순서대로 다시 보내기 위한 순수 큐 로직.
//
// 여러 기기 충돌 규칙 (항목 단위 마지막 쓰기 우선, Per-item Last-Write-Wins):
// - 변경은 전체 덮어쓰기(PUT /api/app-data) 대신 항목별 요청(POST/PUT/DELETE, PATCH /me, PUT /me/preferences)으로 보낸다.
// - 서로 다른 기기가 다른 일정·지출을 고치면 각 항목이 그대로 유지된다.
// - 같은 항목을 두 기기가 고쳤다면 나중에 서버에 도달한 수정이 남는다.
// - 다른 기기가 이미 지운 항목을 수정(404)하거나 삭제(404)하면 대기열을 막지 않고 해당 작업을 정리한다.

import type { ApiFailure, UserPreferences } from "./platform";
import type { AppData, CalendarEvent, Transaction } from "./types";

export type ProfilePatch = {
  userName?: string;
  budget?: number;
};

export type SyncOp =
  | { kind: "create-event"; tempId: string; event: Omit<CalendarEvent, "id"> }
  | { kind: "update-event"; id: string; event: Omit<CalendarEvent, "id"> }
  | { kind: "delete-event"; id: string }
  | { kind: "create-transaction"; tempId: string; tx: Omit<Transaction, "id"> }
  | { kind: "update-transaction"; id: string; tx: Omit<Transaction, "id"> }
  | { kind: "delete-transaction"; id: string }
  | { kind: "update-profile"; patch: ProfilePatch }
  | { kind: "save-preferences"; preferences: UserPreferences }
  | { kind: "replace-app-data"; data: AppData };

const VALID_KINDS = new Set<SyncOp["kind"]>([
  "create-event",
  "update-event",
  "delete-event",
  "create-transaction",
  "update-transaction",
  "delete-transaction",
  "update-profile",
  "save-preferences",
  "replace-app-data",
]);

/** 새 변경을 대기열에 넣는다. 아직 서버에 나가지 않은 생성·설정 작업은 깔끔하게 합친다. */
export function enqueueSyncOp(queue: readonly SyncOp[], op: SyncOp): SyncOp[] {
  const next = [...queue];

  switch (op.kind) {
    case "update-event": {
      // 아직 서버에 나가지 않은 생성 작업이 대기열에 있으면 그 본문을 최신 값으로 갱신한다
      const createIdx = next.findIndex((item) => item.kind === "create-event" && item.tempId === op.id);
      if (createIdx !== -1) {
        next[createIdx] = { kind: "create-event", tempId: op.id, event: op.event };
        return next;
      }
      return [...next, op];
    }

    case "delete-event": {
      const createIdx = next.findIndex((item) => item.kind === "create-event" && item.tempId === op.id);
      if (createIdx !== -1) {
        // 아직 서버에 만들지 않은 일정이면 생성과 후속 수정만 지우고, 연결된 대기 지출의 eventId도 떼어낸다
        return next
          .filter(
            (item) =>
              !(item.kind === "create-event" && item.tempId === op.id) &&
              !(item.kind === "update-event" && item.id === op.id),
          )
          .map((item) => {
            if (item.kind === "create-transaction" && item.tx.eventId === op.id) {
              return { ...item, tx: { ...item.tx, eventId: undefined } };
            }
            if (item.kind === "update-transaction" && item.tx.eventId === op.id) {
              return { ...item, tx: { ...item.tx, eventId: undefined } };
            }
            return item;
          });
      }
      // 이미 서버에 있거나 생성 중인 일정이면, 대기 중인 이전 수정은 빼고 삭제를 뒤에 붙인다
      return [...next.filter((item) => !(item.kind === "update-event" && item.id === op.id)), op];
    }

    case "update-transaction": {
      const createIdx = next.findIndex((item) => item.kind === "create-transaction" && item.tempId === op.id);
      if (createIdx !== -1) {
        next[createIdx] = { kind: "create-transaction", tempId: op.id, tx: op.tx };
        return next;
      }
      return [...next, op];
    }

    case "delete-transaction": {
      const createIdx = next.findIndex((item) => item.kind === "create-transaction" && item.tempId === op.id);
      if (createIdx !== -1) {
        return next.filter(
          (item) =>
            !(item.kind === "create-transaction" && item.tempId === op.id) &&
            !(item.kind === "update-transaction" && item.id === op.id),
        );
      }
      return [...next.filter((item) => !(item.kind === "update-transaction" && item.id === op.id)), op];
    }

    case "update-profile": {
      // 이름과 예산을 연달아 바꿔도 앞의 필드가 사라지지 않게 합친다
      const idx = next.findIndex((item) => item.kind === "update-profile");
      if (idx !== -1) {
        const existing = next[idx] as Extract<SyncOp, { kind: "update-profile" }>;
        next[idx] = { kind: "update-profile", patch: { ...existing.patch, ...op.patch } };
        return next;
      }
      return [...next, op];
    }

    case "save-preferences": {
      return [...next.filter((item) => item.kind !== "save-preferences"), op];
    }

    case "replace-app-data": {
      // 전체 교체(가져오기·백업 복원·초기화)는 이전 앱 데이터 항목 변경을 대체한다 (보조 설정 저장만 유지)
      return [...next.filter((item) => item.kind === "save-preferences"), op];
    }

    default:
      return [...next, op];
  }
}

/** 생성 요청이 끝나 임시 id가 서버 id로 확정되면, 대기열에 남은 수정·삭제·연결 지출의 id도 함께 바꾼다 */
export function rewriteTempIdInQueue(
  queue: readonly SyncOp[],
  target: "event" | "transaction",
  tempId: string,
  serverId: string,
): SyncOp[] {
  return queue.map((op) => {
    if (target === "event") {
      if ((op.kind === "update-event" || op.kind === "delete-event") && op.id === tempId) {
        return { ...op, id: serverId };
      }
      if ((op.kind === "create-transaction" || op.kind === "update-transaction") && op.tx.eventId === tempId) {
        return { ...op, tx: { ...op.tx, eventId: serverId } };
      }
      return op;
    }
    if ((op.kind === "update-transaction" || op.kind === "delete-transaction") && op.id === tempId) {
      return { ...op, id: serverId };
    }
    return op;
  });
}

/**
 * 실패가 나중에 다시 보내면 성공할 수 있는 일시적 오류인지 판단한다.
 * - 네트워크 끊김, 응답 손상, 5xx, 408, 429, 401(토큰 갱신 전) → 대기열에 남기고 재시도
 * - 400·422 같은 영구 입력 오류 → 대기열이 막히지 않도록 안내만 남기고 건너뜀
 */
export function isRetryableSyncFailure(failure: ApiFailure): boolean {
  if (failure.reason === "network" || failure.reason === "bad-body") return true;
  return failure.status === 401 || failure.status === 408 || failure.status === 429 || failure.status >= 500;
}

/** 저장소 문자열을 안전하게 대기열로 복원한다. 깨진 데이터는 무시한다 */
export function parseSyncQueue(raw: string | null): SyncOp[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SyncOp =>
        Boolean(item) && typeof item === "object" && typeof item.kind === "string" && VALID_KINDS.has(item.kind),
    );
  } catch {
    return [];
  }
}

export function serializeSyncQueue(queue: readonly SyncOp[]): string {
  return JSON.stringify(queue);
}

/** 다음 로컬 자정(00:00:00.050)까지 남은 밀리초. 앱이 켜진 채 날짜가 바뀌면 오늘을 갱신하는 데 쓴다 */
export function nextMidnightDelayMs(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 50);
  return Math.max(50, next.getTime() - now.getTime());
}
