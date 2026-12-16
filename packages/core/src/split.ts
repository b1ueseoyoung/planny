// 일정 더치페이(N빵) 정산 계산 및 카카오톡 공유용 문구 생성
import { formatWon } from "./format";

export type SplitRoundUnit = 1 | 10 | 100 | 1000;

export interface SplitResult {
  total: number;
  headcount: number;
  /** 1인당 부담 금액 (반올림 단위 적용) */
  perPerson: number;
  /** (headcount - 1)명에게 받을 총액 */
  receivableTotal: number;
  /** 끝전 차이: total - perPerson * headcount (양수면 본인이 끝전을 더 부담, 음수면 덜 부담) */
  remainder: number;
}

/**
 * 총액을 인원수로 나눈 더치페이 정산 금액을 계산한다.
 * unit(기본 100원) 단위로 반올림해 송금하기 편한 숫자를 만든다.
 */
export function computeSplit(total: number, rawHeadcount: number, unit: SplitRoundUnit = 100): SplitResult {
  const safeTotal = Math.max(0, Math.round(total));
  const headcount = Math.min(30, Math.max(1, Math.round(rawHeadcount)));
  const rawPerPerson = safeTotal / headcount;
  const perPerson = unit > 1 ? Math.round(rawPerPerson / unit) * unit : Math.round(rawPerPerson);
  const receivableTotal = perPerson * Math.max(0, headcount - 1);
  const remainder = safeTotal - perPerson * headcount;

  return {
    total: safeTotal,
    headcount,
    perPerson,
    receivableTotal,
    remainder,
  };
}

/** 메신저에 바로 붙여넣을 수 있는 정산 안내 문구 생성 */
export function formatSplitShareText(params: {
  title: string;
  split: SplitResult;
  people?: readonly string[];
  isActual: boolean;
}): string {
  const { title, split, people = [], isActual } = params;
  const basis = isActual ? "실제 지출" : "예상 지출";
  const members = people.length > 0 ? ` (${people.join(", ")} 포함 ${split.headcount}명)` : ` (${split.headcount}명)`;
  const lines = [
    `[${title}] 정산 안내`,
    `• ${basis} 합계: ${formatWon(split.total)}${members}`,
    `• 1인 정산 금액: ${formatWon(split.perPerson)}`,
  ];
  if (split.headcount > 1) {
    lines.push(`• 받을 총액 (${split.headcount - 1}명): ${formatWon(split.receivableTotal)}`);
  }
  return lines.join("\n");
}
