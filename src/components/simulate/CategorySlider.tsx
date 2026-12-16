"use client";

import type { Category } from "@planny/core/types";
import { CATEGORY_LABEL } from "@planny/core/categories";
import { formatCompact, formatWon } from "@planny/core/format";
import { CategoryIcon } from "@/components/ui/CategoryIcon";

const CATEGORY_TIPS: Partial<Record<Category, string>> = {
  delivery: "배달 대신 장보기나 포장 주문을 주 1~2회만 섞어도 배달비까지 함께 줄어요.",
  cafe: "텀블러 할인이나 사내·홈카페를 번갈아 이용하면 체감 부담이 적어요.",
  meal: "평일 점심 한두 끼를 도시락이나 간편식으로 바꾸면 식비가 크게 줄어요.",
  shopping: "장바구니에 담아두고 24시간 뒤에 다시 보면 충동 구매를 절반 가까이 막을 수 있어요.",
  culture: "통신사·카드 제휴 할인이나 조조·문화의 날을 챙겨 보세요.",
  grocery: "장보기 전에 냉장고 재고를 먼저 확인하고 필요한 품목만 메모해 보세요.",
  transport: "알뜰교통카드·기후동행카드나 도보 이동을 섞으면 교통비가 눈에 띄게 줄어요.",
};

/** 카테고리 하나를 0~50%까지 줄여 보는 슬라이더 */
export function CategorySlider({
  category,
  base,
  ratio,
  periodLabel,
  onChange,
}: {
  category: Category;
  /** 조정 전 예상 금액 */
  base: number;
  /** 0~1 */
  ratio: number;
  /** "남은 기간 예상" 또는 "한 달 예상" */
  periodLabel: string;
  onChange: (ratio: number) => void;
}) {
  const percent = Math.round(ratio * 100);
  const saving = Math.round(base * ratio);
  const id = `slider-${category}`;
  const tip = CATEGORY_TIPS[category];

  return (
    <li>
      <div className="flex items-center gap-3">
        <CategoryIcon category={category} />
        <div className="min-w-0 flex-1">
          <label htmlFor={id} className="block text-[15px] font-semibold text-ink">
            {CATEGORY_LABEL[category]}
          </label>
          <p className="text-xs text-muted">
            {periodLabel} {formatCompact(base)}원
          </p>
        </div>
        <div className="text-right">
          <p className="text-sm font-semibold text-ink">{saving > 0 ? `−${formatCompact(saving)}원` : "그대로"}</p>
          <p className="text-xs text-muted">{percent}% 줄이기</p>
        </div>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={50}
        step={5}
        value={percent}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        aria-valuetext={`${percent}% 줄이기, ${formatWon(saving)} 절약`}
        className="mt-3 w-full accent-primary"
      />
      {ratio > 0 && tip && <p className="mt-1.5 text-xs text-ink-2">팁: {tip}</p>}
    </li>
  );
}
