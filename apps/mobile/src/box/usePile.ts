// 쌓기 계산을 화면이 멈추지 않게 조금씩 나눠 돌린다. 같은 상자는 다시 계산하지 않는다.
import type { BoxItem } from "@planny/core/month-box";
import { useEffect, useMemo, useState } from "react";
import { areaPerWon, stackItems, type Pile, type PileInput, type PileSize, type PlacedItem } from "./pile";

/** 한 번에 이만큼(ms)만 계산하고 화면에 차례를 넘긴다 */
const SLICE_MS = 12;
const CACHE_SIZE = 4;
const cache = new Map<string, Pile>();

export interface PileRequest {
  size: PileSize | null;
  capacity: number;
  items: BoxItem[];
  /** 이미 쌓여 있는 물건. 있으면 크기 기준(perWon)도 그때 것을 넘긴다 */
  resting?: PlacedItem[];
  perWon?: number;
  /** 예산을 넘긴 상자인지 */
  over?: boolean;
  /** false면 계산하지 않고 마지막 결과를 유지한다 (화면이 가려져 있을 때) */
  enabled?: boolean;
}

export interface PileResult {
  key: string;
  /** 이 결과를 만든 물건 목록. 새 목록을 넘긴 직후에는 아직 앞 목록의 결과일 수 있다 */
  items: BoxItem[];
  pile: Pile;
}

export function usePile(options: PileRequest): PileResult | null {
  const { size, capacity, items, resting, perWon, over = false, enabled = true } = options;
  const [result, setResult] = useState<PileResult | null>(null);

  const request = useMemo(() => {
    if (!size || size.width <= 0 || size.height <= 0 || items.length === 0) return null;
    const weights = items.reduce((sum, i) => sum + i.weight, 0);
    const scale = perWon ?? areaPerWon(size, capacity, weights);
    const input: PileInput = { size, areaPerWon: scale, falling: items, resting, over };
    const key = [
      Math.round(size.width),
      Math.round(size.height),
      scale.toFixed(5),
      over,
      resting?.map((i) => i.id).join(",") ?? "",
      items.map((i) => `${i.id}:${i.object}:${Math.round(i.weight)}`).join(","),
    ].join("|");
    return { key, input };
  }, [capacity, items, over, perWon, resting, size]);

  useEffect(() => {
    if (!enabled || !request) return;
    const { key, input } = request;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const finish = (pile: Pile) => {
      cache.delete(key);
      cache.set(key, pile);
      if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
      setResult({ key, items: input.falling, pile });
    };

    const saved = cache.get(key);
    const steps = saved ? null : stackItems(input);
    const run = () => {
      if (!steps) {
        finish(saved!);
        return;
      }
      const until = Date.now() + SLICE_MS;
      for (;;) {
        const { done, value } = steps.next();
        if (done) {
          finish(value);
          return;
        }
        if (Date.now() >= until) break;
      }
      timer = setTimeout(run, 0);
    };
    timer = setTimeout(run, 0);
    return () => clearTimeout(timer);
  }, [enabled, request]);

  return request ? result : null;
}
