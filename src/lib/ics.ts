// RFC 5545 iCalendar(.ics) 가져오기·내보내기 (구글 캘린더·애플 캘린더 호환)
import type { CalendarEvent, ISODate } from "./types";
import { addDays, isSupportedDate, toISODate } from "./date";
import { formatWon } from "./format";
import { predictionTotal } from "./forecast";

export interface ParsedIcsEvent {
  uid: string;
  title: string;
  startDate: ISODate;
  endDate: ISODate;
  location: string | null;
}

function unescapeIcs(value: string): string {
  return value
    .replace(/\\n/gi, " ")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .trim();
}

function escapeIcs(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

/** YYYYMMDD 또는 YYYYMMDDTHHMMSS(Z) 문자열을 YYYY-MM-DD(한국 시간 기준)로 바꾼다 */
function parseIcsDateValue(raw: string): { date: ISODate; isDateOnly: boolean } | null {
  const v = raw.trim();
  const dateOnly = v.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dateOnly) {
    const iso = toISODate(Number(dateOnly[1]), Number(dateOnly[2]), Number(dateOnly[3]));
    return isSupportedDate(iso) ? { date: iso, isDateOnly: true } : null;
  }

  const dateTime = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/);
  if (dateTime) {
    const y = Number(dateTime[1]);
    const m = Number(dateTime[2]);
    const d = Number(dateTime[3]);
    const hh = Number(dateTime[4]);
    const mm = Number(dateTime[5]);
    const ss = Number(dateTime[6]);
    const isUtc = Boolean(dateTime[7]);
    if (isUtc) {
      // UTC 타임스탬프는 한국 시간(UTC+9) 날짜로 보정
      const ms = Date.UTC(y, m - 1, d, hh, mm, ss) + 9 * 60 * 60 * 1000;
      const kst = new Date(ms);
      const iso = toISODate(kst.getUTCFullYear(), kst.getUTCMonth() + 1, kst.getUTCDate());
      return isSupportedDate(iso) ? { date: iso, isDateOnly: false } : null;
    }
    const iso = toISODate(y, m, d);
    return isSupportedDate(iso) ? { date: iso, isDateOnly: false } : null;
  }

  return null;
}

/** .ics 문자열에서 VEVENT 목록을 파싱한다 */
export function parseIcsEvents(rawText: string): ParsedIcsEvent[] {
  // RFC 5545 줄 접기(CRLF + 공백/탭) 복원
  const unfolded = rawText.replace(/^\uFEFF/, "").replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "");
  const lines = unfolded.split(/\r?\n/);

  const events: ParsedIcsEvent[] = [];
  let inEvent = false;
  let uid = "";
  let title = "";
  let location: string | null = null;
  let start: { date: ISODate; isDateOnly: boolean } | null = null;
  let end: { date: ISODate; isDateOnly: boolean } | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === "BEGIN:VEVENT") {
      inEvent = true;
      uid = "";
      title = "";
      location = null;
      start = null;
      end = null;
      continue;
    }
    if (trimmed === "END:VEVENT") {
      if (inEvent && title && start) {
        let endDate = start.date;
        if (end) {
          // RFC 5545 종일 일정의 DTEND는 다음 날(exclusive)로 기록되므로 하루를 뺀다
          const adjusted = end.isDateOnly ? addDays(end.date, -1) : end.date;
          endDate = adjusted >= start.date ? adjusted : start.date;
        }
        events.push({
          uid: uid || `${start.date}-${title}`,
          title: title.slice(0, 100),
          startDate: start.date,
          endDate,
          location: location ? location.slice(0, 100) : null,
        });
      }
      inEvent = false;
      continue;
    }
    if (!inEvent) continue;

    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;
    const keyPart = line.slice(0, colonIdx).toUpperCase();
    const propName = keyPart.split(";")[0];
    const value = line.slice(colonIdx + 1);

    if (propName === "UID") uid = value.trim();
    else if (propName === "SUMMARY") title = unescapeIcs(value);
    else if (propName === "LOCATION") {
      const loc = unescapeIcs(value);
      location = loc || null;
    } else if (propName === "DTSTART") {
      start = parseIcsDateValue(value);
    } else if (propName === "DTEND") {
      end = parseIcsDateValue(value);
    }
  }

  return events.sort((a, b) => a.startDate.localeCompare(b.startDate));
}

function toIcsCompactDate(date: ISODate): string {
  return date.replace(/-/g, "");
}

/** Planny 일정 목록을 표준 iCalendar(.ics) 텍스트로 내보낸다 */
export function exportEventsToIcs(events: readonly CalendarEvent[]): string {
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Planny//Future Spending Calendar//KO",
    "CALSCALE:GREGORIAN",
    "X-WR-CALNAME:Planny 일정",
  ];

  for (const event of events) {
    const dtStart = toIcsCompactDate(event.startDate);
    const dtEnd = toIcsCompactDate(addDays(event.endDate, 1));
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${escapeIcs(event.id)}@planny.app`);
    lines.push(`DTSTART;VALUE=DATE:${dtStart}`);
    lines.push(`DTEND;VALUE=DATE:${dtEnd}`);
    lines.push(`SUMMARY:${escapeIcs(event.title)}`);
    if (event.location) {
      lines.push(`LOCATION:${escapeIcs(event.location)}`);
    }
    if (event.prediction) {
      const total = predictionTotal(event.prediction);
      const breakdown = event.prediction.items.map((i) => `${i.label} ${formatWon(i.amount)}`).join(", ");
      const desc = `예상 지출: ${formatWon(total)}${breakdown ? ` (${breakdown})` : ""}`;
      lines.push(`DESCRIPTION:${escapeIcs(desc)}`);
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
