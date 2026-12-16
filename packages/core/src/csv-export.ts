// 지출 내역을 엑셀·구글 시트에서 한글이 깨지지 않는 UTF-8 BOM CSV로 내보낸다.
import type { CalendarEvent, Transaction } from "./types";
import { CATEGORY_LABEL } from "./categories";

/** CSV 셀 이스케이프 + 수식 인젝션(=, +, -, @ 시작) 방지 */
function escapeCsvCell(raw: string): string {
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * 거래 목록을 날짜 내림차순 UTF-8 BOM CSV 문자열로 변환한다.
 * 컬럼: 이용일자,가맹점명,이용금액,카테고리,연결일정 (parseCardCsv 헤더와 그대로 호환)
 */
export function exportTransactionsToCsv(
  transactions: readonly Transaction[],
  events: readonly Pick<CalendarEvent, "id" | "title">[] = [],
): string {
  const eventTitleById = new Map(events.map((e) => [e.id, e.title]));
  const sorted = [...transactions].sort((a, b) => b.date.localeCompare(a.date));

  const header = "이용일자,가맹점명,이용금액,카테고리,연결일정";
  const rows = sorted.map((t) => {
    const linkedTitle = t.eventId ? (eventTitleById.get(t.eventId) ?? "") : "";
    return [
      escapeCsvCell(t.date),
      escapeCsvCell(t.merchant),
      String(t.amount),
      escapeCsvCell(CATEGORY_LABEL[t.category]),
      escapeCsvCell(linkedTitle),
    ].join(",");
  });

  return `\uFEFF${[header, ...rows].join("\r\n")}\r\n`;
}
