// 카드 승인 문자·카카오톡 알림·영수증 텍스트에서 지출 내역을 자동 추출한다.
// 브라우저·서버 양쪽에서 동작하는 순수 함수 (AI 키가 없어도 즉시 동작).
import type { CalendarEvent, Category, ISODate } from "./types";
import { inferCategory } from "./csv-import";
import { isSupportedDate, parseISODate, toISODate } from "./date";

export interface ParsedExpenseItem {
  date: ISODate;
  merchant: string;
  amount: number;
  category: Category;
  eventId?: string;
  eventTitle?: string;
}

export interface ExpensePasteResult {
  items: ParsedExpenseItem[];
  skippedCancelled: number;
}

const CANCEL_PATTERN = /승인\s*취소|결제\s*취소|매입\s*취소|취소\s*승인|환불|결제\s*거절|승인\s*거절|입금/;

const CARD_NOISE_PATTERNS: RegExp[] = [
  /\[(?:Web발신|국외발신|국제발신)\]/gi,
  /(?:신한|KB국민|국민|삼성|현대|롯데|우리|하나|NH농협|농협|IBK기업|기업|BC|비씨|카카오뱅크|토스뱅크|케이뱅크|씨티|SC제일|수협|우체국|네이버페이|카카오페이|삼성페이|애플페이)\s*(?:카드|체크|신용)?/gi,
  /(?:체크|신용|해외|국내)?\s*(?:승인|결제|출금|사용|이용)/g,
  /(?:일시불|할부\s*\d+개월|\d+개월\s*할부)/g,
  /(?:누적|잔액|한도)\s*[\d,]+\s*원?/g,
  /\d{4}[-.\s/]?\d{1,2}[-.\s/]?\d{1,2}/g,
  /\b\d{1,2}[./-]\d{1,2}\b/g,
  /\d{1,2}\s*월\s*\d{1,2}\s*일/g,
  /\b\d{1,2}:\d{2}(?::\d{2})?\b/g,
  /[가-힣]\*[가-힣*]?님?/g,
  /\b\d{1,4}\*{2,}\d{0,4}\b/g,
  /\([\d*]+\)/g,
  /\d+(?:\.\d+)?\s*만\s*(?:\d+\s*천)?\s*원/g,
  /[\d,]+\s*원/g,
];

function extractDate(block: string, defaultDate: ISODate): ISODate {
  const { y } = parseISODate(defaultDate);

  const full = block.match(/(20\d{2})[-./](\d{1,2})[-./](\d{1,2})/);
  if (full) {
    const candidate = toISODate(Number(full[1]), Number(full[2]), Number(full[3]));
    if (isSupportedDate(candidate)) return candidate;
  }

  const ko = block.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  if (ko) {
    const candidate = toISODate(y, Number(ko[1]), Number(ko[2]));
    if (isSupportedDate(candidate)) return candidate;
  }

  const md = block.match(/\b(0?[1-9]|1[0-2])[./](0?[1-9]|[12]\d|3[01])\b/);
  if (md) {
    const candidate = toISODate(y, Number(md[1]), Number(md[2]));
    if (isSupportedDate(candidate)) return candidate;
  }

  return defaultDate;
}

function extractAmount(block: string): number | null {
  // 누적·잔액 금액을 실제 결제 금액으로 착각하지 않도록 먼저 제거한다
  const withoutBalance = block.replace(/(?:누적|잔액|한도)\s*[\d,]+\s*원?/g, " ");

  // "2.5만원", "3만원", "1만 5천원"
  const manMatch = withoutBalance.match(/(\d+(?:\.\d+)?)\s*만\s*(?:(\d+)\s*천)?\s*원/);
  if (manMatch) {
    const man = Math.round(Number(manMatch[1]) * 10_000);
    const cheon = manMatch[2] ? Number(manMatch[2]) * 1_000 : 0;
    const total = man + cheon;
    if (total > 0 && total <= 1_000_000_000) return total;
  }

  // "15,800원", "5500원"
  const wonMatches = [...withoutBalance.matchAll(/(\d{1,3}(?:,\d{3})+|\d{3,9})\s*원/g)];
  if (wonMatches.length > 0) {
    const num = Number(wonMatches[0][1].replace(/,/g, ""));
    if (Number.isFinite(num) && num > 0 && num <= 1_000_000_000) return num;
  }

  // "일시불 15,800"처럼 원이 생략된 쉼표 금액
  const plainComma = withoutBalance.match(/(?:일시불|승인|결제)?\s*(\d{1,3}(?:,\d{3})+)(?!\d)/);
  if (plainComma) {
    const num = Number(plainComma[1].replace(/,/g, ""));
    if (Number.isFinite(num) && num > 0 && num <= 1_000_000_000) return num;
  }

  return null;
}

function extractMerchant(block: string): string | null {
  // 줄 단위로 쪼개서 노이즈를 걷어낸 뒤 가장 가맹점다운 토큰을 고른다
  const cleanedLines = block
    .split("\n")
    .map((line) => {
      let s = line;
      for (const re of CARD_NOISE_PATTERNS) {
        s = s.replace(re, " ");
      }
      return s
        .replace(/[[\]()<>·•|]/g, " ")
        .replace(/\b\d+\b/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    })
    .filter((s) => s.length >= 2 && !/^(님|원|사용|결제|승인|카드|체크|신용|일시불)$/.test(s));

  if (cleanedLines.length === 0) return null;
  // 보통 카드 SMS의 마지막 줄에 가맹점명이 온다
  return cleanedLines[cleanedLines.length - 1].slice(0, 60);
}

/** 같은 날 일정이 있으면 가장 잘 어울리는 일정 ID를 연결 제안한다 */
export function matchEventForExpense(
  date: ISODate,
  merchant: string,
  events: readonly Pick<CalendarEvent, "id" | "title" | "startDate" | "endDate" | "location">[],
): { eventId: string; eventTitle: string } | null {
  const sameDay = events.filter((e) => e.startDate <= date && date <= e.endDate);
  if (sameDay.length === 0) return null;
  if (sameDay.length === 1) return { eventId: sameDay[0].id, eventTitle: sameDay[0].title };

  const normalizedMerchant = merchant.toLowerCase();
  const matched = sameDay.find((e) => {
    const loc = e.location?.replace(/동$/, "").toLowerCase();
    return Boolean(loc && loc.length >= 2 && normalizedMerchant.includes(loc));
  });
  const picked = matched ?? sameDay[0];
  return { eventId: picked.id, eventTitle: picked.title };
}

/** 여러 건의 SMS/결제 알림을 블록 단위로 나눈다 */
function splitBlocks(raw: string): string[] {
  const normalized = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!normalized) return [];

  // 1) [Web발신] 등 명확한 SMS 구분자가 2번 이상 나오면 그 기준으로 분리
  if ((normalized.match(/\[(?:Web발신|국외발신|국제발신)\]/gi)?.length ?? 0) >= 2) {
    return normalized
      .split(/(?=\[(?:Web발신|국외발신|국제발신)\])/i)
      .map((b) => b.trim())
      .filter(Boolean);
  }

  // 2) 빈 줄 기준 분리
  const byBlank = normalized
    .split(/\n\s*\n+/)
    .map((b) => b.trim())
    .filter(Boolean);
  if (byBlank.length >= 2) return byBlank;

  // 3) 한 줄마다 금액이 들어있는 간단한 목록("스타벅스 5,500원\n배민 24,000원")이면 줄 단위로 분리
  const lines = normalized
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length >= 2 && lines.every((l) => extractAmount(l) !== null)) {
    return lines;
  }

  return [normalized];
}

export function parseExpenseText(
  rawText: string,
  defaultDate: ISODate,
  events: readonly Pick<CalendarEvent, "id" | "title" | "startDate" | "endDate" | "location">[] = [],
): ExpensePasteResult {
  const blocks = splitBlocks(rawText);
  const items: ParsedExpenseItem[] = [];
  let skippedCancelled = 0;

  for (const block of blocks) {
    if (CANCEL_PATTERN.test(block)) {
      skippedCancelled++;
      continue;
    }
    const amount = extractAmount(block);
    if (!amount) continue;
    const merchant = extractMerchant(block);
    if (!merchant) continue;
    const date = extractDate(block, defaultDate);
    const category = inferCategory(merchant);
    const matchedEvent = matchEventForExpense(date, merchant, events);
    items.push({
      date,
      merchant,
      amount,
      category,
      ...(matchedEvent ? { eventId: matchedEvent.eventId, eventTitle: matchedEvent.eventTitle } : {}),
    });
  }

  return { items, skippedCancelled };
}
