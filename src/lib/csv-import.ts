// 카드사·은행 CSV 파일을 읽어 Planny의 Transaction 목록으로 변환한다.
import { CATEGORIES, type Category, type ISODate, type Transaction } from "./types";
import { isSupportedDate, toISODate } from "./date";

export interface ParsedCsvTransaction {
  date: ISODate;
  amount: number;
  category: Category;
  merchant: string;
}

export interface CsvImportResult {
  rows: ParsedCsvTransaction[];
  skippedDuplicates: number;
  skippedInvalid: number;
}

const DATE_HEADERS = ["날짜", "이용일", "이용일자", "거래일", "거래일시", "승인일", "승인일시", "결제일", "date"];
const MERCHANT_HEADERS = ["가맹점", "가맹점명", "사용처", "내용", "적요", "내역", "상호", "상호명", "merchant", "description"];
const AMOUNT_HEADERS = ["금액", "이용금액", "결제금액", "출금", "출금액", "승인금액", "거래금액", "amount"];
const CATEGORY_HEADERS = ["카테고리", "업종", "분류", "category"];
const STATUS_HEADERS = ["상태", "취소여부", "구분", "status"];

const CATEGORY_MAP: Record<string, Category> = {
  식사: "meal",
  외식: "meal",
  음식점: "meal",
  한식: "meal",
  카페: "cafe",
  간식: "cafe",
  커피: "cafe",
  배달: "delivery",
  장보기: "grocery",
  마트: "grocery",
  편의점: "grocery",
  교통: "transport",
  대중교통: "transport",
  주유: "transport",
  숙박: "lodging",
  호텔: "lodging",
  쇼핑: "shopping",
  온라인쇼핑: "shopping",
  의류: "shopping",
  문화: "culture",
  여가: "culture",
  영화: "culture",
  선물: "gift",
  경조사: "gift",
  정기결제: "subscription",
  구독: "subscription",
  통신: "subscription",
  기타: "etc",
};

const MERCHANT_RULES: { category: Category; pattern: RegExp }[] = [
  { category: "delivery", pattern: /배달의민족|배민|쿠팡이츠|요기요|땡겨요/i },
  { category: "cafe", pattern: /스타벅스|투썸|이디야|메가커피|컴포즈|빽다방|폴바셋|블루보틀|할리스|카페|커피|베이커리|파리바게뜨|뚜레쥬르/i },
  { category: "grocery", pattern: /이마트|홈플러스|롯데마트|하나로마트|코스트코|마켓컬리|노브랜드|GS25|CU|세븐일레븐|이마트24|편의점|마트/i },
  { category: "transport", pattern: /지하철|버스|택시|카카오T|티머니|코레일|KTX|SRT|고속버스|주유|하이패스|주차/i },
  { category: "subscription", pattern: /넷플릭스|유튜브|스포티파이|애플|아이클라우드|멜론|티빙|웨이브|쿠팡와우|네이버플러스|통신|SKT|KT|LG\s?U\+|월세|관리비|보험/i },
  { category: "lodging", pattern: /호텔|모텔|리조트|펜션|에어비앤비|야놀자|여기어때|아고다|부킹닷컴/i },
  { category: "culture", pattern: /CGV|메가박스|롯데시네마|인터파크|예스24|교보문고|알라딘|미술관|박물관|전시|공연|영화/i },
  { category: "shopping", pattern: /쿠팡|무신사|올리브영|다이소|유니클로|자라|에이치앤엠|백화점|아울렛|네이버페이|11번가|지마켓/i },
  { category: "gift", pattern: /축의금|부의금|선물|꽃집|플라워/i },
  { category: "meal", pattern: /식당|김밥|국밥|라멘|초밥|파스타|버거|맥도날드|버거킹|치킨|피자|분식|고기|삼겹살|횟집|호프|포차/i },
];

/** RFC 4180 스타일 CSV 한 줄씩 파싱 (따옴표 안 쉼표·이스케이프 지원) */
function parseCsvLines(raw: string): string[][] {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = "";
    } else if (ch === "\n") {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) rows.push(row);
  return rows;
}

function detectDelimiter(text: string): string {
  const firstLine = text.split("\n").find((l) => l.trim().length > 0) ?? "";
  const tabs = (firstLine.match(/\t/g) ?? []).length;
  const commas = (firstLine.match(/,/g) ?? []).length;
  return tabs > commas ? "\t" : ",";
}

function normalizeHeader(cell: string): string {
  return cell.trim().toLowerCase().replace(/\s+/g, "");
}

function findColumn(headers: string[], candidates: string[]): number {
  const normalized = headers.map(normalizeHeader);
  for (const candidate of candidates) {
    const idx = normalized.findIndex((h) => h === candidate || h.includes(candidate));
    if (idx !== -1) return idx;
  }
  return -1;
}

export function parseKoreanDate(raw: string): ISODate | null {
  const cleaned = raw.trim();
  const sep = cleaned.match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
  if (sep) {
    const candidate = toISODate(Number(sep[1]), Number(sep[2]), Number(sep[3]));
    return isSupportedDate(candidate) ? candidate : null;
  }
  const compact = cleaned.match(/^(\d{4})(\d{2})(\d{2})/);
  if (compact) {
    const candidate = toISODate(Number(compact[1]), Number(compact[2]), Number(compact[3]));
    return isSupportedDate(candidate) ? candidate : null;
  }
  return null;
}

function parseAmount(raw: string): number | null {
  const cleaned = raw.replace(/[,원\s]/g, "");
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num === 0) return null;
  return Math.round(Math.abs(num));
}

export function inferCategory(merchant: string, rawCategory?: string): Category {
  if (rawCategory) {
    const trimmed = rawCategory.trim().toLowerCase();
    if ((CATEGORIES as readonly string[]).includes(trimmed)) return trimmed as Category;
    for (const [key, cat] of Object.entries(CATEGORY_MAP)) {
      if (trimmed.includes(key)) return cat;
    }
  }
  for (const rule of MERCHANT_RULES) {
    if (rule.pattern.test(merchant)) return rule.category;
  }
  return "etc";
}

function txKey(date: ISODate, amount: number, merchant: string): string {
  return `${date}|${amount}|${merchant.trim().toLowerCase()}`;
}

/**
 * 카드/은행 CSV 텍스트를 파싱해 거래 목록을 반환한다.
 * existing을 넘기면 날짜·금액·사용처가 같은 중복 내역은 자동으로 건너뛴다.
 */
export function parseCardCsv(csvText: string, existing: Transaction[] = []): CsvImportResult {
  const grid = parseCsvLines(csvText);
  if (grid.length === 0) return { rows: [], skippedDuplicates: 0, skippedInvalid: 0 };

  // 헤더 줄 찾기 (카드사 CSV는 상단에 안내 문구가 1~3줄 있을 수 있다)
  let headerIdx = -1;
  let dateCol = -1;
  let merchantCol = -1;
  let amountCol = -1;
  let categoryCol = -1;
  let statusCol = -1;

  for (let i = 0; i < Math.min(grid.length, 6); i++) {
    const d = findColumn(grid[i], DATE_HEADERS);
    const m = findColumn(grid[i], MERCHANT_HEADERS);
    const a = findColumn(grid[i], AMOUNT_HEADERS);
    if (d !== -1 && m !== -1 && a !== -1) {
      headerIdx = i;
      dateCol = d;
      merchantCol = m;
      amountCol = a;
      categoryCol = findColumn(grid[i], CATEGORY_HEADERS);
      statusCol = findColumn(grid[i], STATUS_HEADERS);
      break;
    }
  }

  // 헤더가 없으면 [날짜, 사용처, 금액, (카테고리)] 순서로 가정
  const startRow = headerIdx === -1 ? 0 : headerIdx + 1;
  if (headerIdx === -1) {
    dateCol = 0;
    merchantCol = 1;
    amountCol = 2;
    categoryCol = 3;
  }

  const seen = new Set(existing.map((t) => txKey(t.date, t.amount, t.merchant)));
  const rows: ParsedCsvTransaction[] = [];
  let skippedDuplicates = 0;
  let skippedInvalid = 0;

  for (let i = startRow; i < grid.length; i++) {
    const line = grid[i];
    if (statusCol !== -1 && /취소|환불|입금/.test(line[statusCol] ?? "")) {
      skippedInvalid++;
      continue;
    }
    const date = parseKoreanDate(line[dateCol] ?? "");
    const merchant = (line[merchantCol] ?? "").trim().slice(0, 100);
    const amount = parseAmount(line[amountCol] ?? "");
    if (!date || !merchant || !amount || amount > 1_000_000_000) {
      skippedInvalid++;
      continue;
    }
    const key = txKey(date, amount, merchant);
    if (seen.has(key)) {
      skippedDuplicates++;
      continue;
    }
    seen.add(key);
    const category = inferCategory(merchant, categoryCol !== -1 ? line[categoryCol] : undefined);
    rows.push({ date, amount, category, merchant });
  }

  return { rows, skippedDuplicates, skippedInvalid };
}

export const SAMPLE_CSV = [
  "이용일자,가맹점명,이용금액,카테고리",
  "2026-11-20,스타벅스 성수점,5500,카페",
  "2026-11-21,배달의민족,24000,배달",
  "2026-11-22,이마트24,8900,편의점",
  "2026-11-23,카카오T 택시,13200,교통",
].join("\n");
