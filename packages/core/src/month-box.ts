// '이번 달 상자': 한 달 예산을 상자로 보고, 쓴 돈과 앞으로 쓸 돈, 남는 돈을 물건으로 바꾼다.
// 물건의 넓이가 금액이다. 금액 계산은 forecast.ts의 결과를 그대로 쓰고, 여기서는 나누고 묶기만 한다.
import { CATEGORY_LABEL } from "./categories";
import { addDays, diffDays, monthEnd, monthKey, monthStart, parseISODate } from "./date";
import { isUpcoming, predictionTotal, remainingFixedExpenses } from "./forecast";
import { formatWon } from "./format";
import { CHICKEN_PRICE, COFFEE_PRICE } from "./home-summary";
import type {
  AppData,
  CalendarEvent,
  Category,
  EventPrediction,
  EventType,
  FixedExpense,
  ISODate,
  MonthForecast,
  PredictedItem,
  Transaction,
} from "./types";

/** 아직 저장하지 않은 일정(일정 추가 화면)의 물건 id. 큰 일정은 뒤에 #번호가 붙어 여러 개가 된다 */
export const NEW_EVENT_ID = "event_new";

/** 상자에 담는 물건 그림의 이름 */
export const BOX_OBJECTS = [
  "chicken",
  "coffee",
  "stew",
  "riceball",
  "cake",
  "bus",
  "foodbag",
  "phone",
  "beer",
  "grocery",
  "ticket",
  "taxi",
  "suitcase",
  "shoppingbag",
  "gift",
  "purse",
] as const;
export type BoxObject = (typeof BOX_OBJECTS)[number];

/** spent: 쓴 돈, routine: 남은 날 생활비, fixed: 남은 고정 지출, event: 다가오는 일정, left: 남는 돈 */
export type BoxItemKind = "spent" | "routine" | "fixed" | "event" | "left";

export interface BoxItem {
  id: string;
  kind: BoxItemKind;
  object: BoxObject;
  title: string;
  /** 그 돈을 쓴 날 또는 쓸 날 (여러 날을 묶었으면 null) */
  date: ISODate | null;
  /** 눌렀을 때 보여 줄 금액 */
  amount: number;
  /** 그림 넓이가 될 금액. 큰 지출은 여러 개로 나눠 그려서 amount보다 작다 */
  weight: number;
  transactionId?: string;
  eventId?: string;
}

/** 남거나 모자란 돈을 빗댄 것 */
export interface Treat {
  object: "chicken" | "coffee";
  count: number;
}

export interface MonthBox {
  /** 떨어지는 순서: 쓴 돈, 앞으로 쓸 돈, 남는 돈 */
  items: BoxItem[];
  /** 상자 크기가 되는 금액 (예산) */
  capacity: number;
  balance: number;
  treat: Treat | null;
}

const CHICKEN = /치킨|통닭|닭강정|bhc|bbq|교촌|굽네/i;
const DRINK = /맥주|호프|포차|이자카야|술집|주점|와인|칵테일|회식|송년회|신년회|뒤풀이/;
const CAKE = /케이크|디저트|베이커리|빵집/;
const CONVENIENCE = /편의점|GS25|세븐일레븐|이마트24|미니스톱|(^|\s)CU(\s|$)/i;
const RICEBALL = /김밥|주먹밥|도시락/;
const TAXI = /택시|카카오\s?T|우버/i;

/** 지출 한 건이나 예상 항목에 어울리는 물건 */
export function objectForSpend(category: Category, label: string): BoxObject {
  switch (category) {
    case "meal":
      return CHICKEN.test(label) ? "chicken" : DRINK.test(label) ? "beer" : RICEBALL.test(label) ? "riceball" : "stew";
    case "cafe":
      return CAKE.test(label) ? "cake" : "coffee";
    case "delivery":
      return CHICKEN.test(label) ? "chicken" : "foodbag";
    case "grocery":
      return CONVENIENCE.test(label) ? "riceball" : "grocery";
    case "transport":
      return TAXI.test(label) ? "taxi" : "bus";
    case "lodging":
      return "suitcase";
    case "shopping":
      return "shoppingbag";
    case "culture":
      return "ticket";
    case "gift":
      return CAKE.test(label) ? "cake" : "gift";
    case "subscription":
      return "phone";
    default:
      return "purse";
  }
}

/** 일정에 어울리는 물건. 제목과 종류로 정하고, 모르겠으면 가장 비싼 항목을 따른다 */
export function objectForEvent(title: string, eventType: EventType, items: PredictedItem[]): BoxObject {
  if (/생일/.test(title)) return "cake";
  if (/결혼|돌잔치|집들이|축의/.test(title)) return "gift";
  if (/여행|호캉스|캠핑/.test(title) || eventType === "travel") return "suitcase";
  if (/전시|영화|공연|콘서트|뮤지컬|연극|경기|놀이공원/.test(title) || eventType === "performance") return "ticket";
  if (/카페|커피/.test(title)) return "coffee";
  if (DRINK.test(title) || eventType === "work" || eventType === "friends") return "beer";
  const biggest = items.reduce<PredictedItem | null>((best, i) => (!best || i.amount > best.amount ? i : best), null);
  if (biggest) return objectForSpend(biggest.category, biggest.label);
  return eventType === "date" ? "stew" : "purse";
}

/** 남는 돈이나 모자란 돈을 치킨, 커피로. 남을 때는 버림, 모자랄 때는 올림해서 실제보다 좋게 말하지 않는다 */
export function treatFor(balance: number): Treat | null {
  const round = balance < 0 ? Math.ceil : Math.floor;
  const amount = Math.abs(balance);
  if (amount >= CHICKEN_PRICE) return { object: "chicken", count: round(amount / CHICKEN_PRICE) };
  const cups = round(amount / COFFEE_PRICE);
  return cups > 0 ? { object: "coffee", count: cups } : null;
}

/** 쓴 돈 물건은 이만큼까지만. 넘으면 작은 지출부터 묶는다 */
const MAX_SPENT = 26;
const MAX_ROUTINE = 12;
const MAX_LEFT = 24;
/** 물건 하나가 상자에서 차지하는 비율의 아래와 위 */
const MIN_SHARE = 0.009;
const MAX_SHARE = 0.16;

const byWeight = (a: BoxItem, b: BoxItem) => b.weight - a.weight || a.id.localeCompare(b.id);

function singleSpent(t: Transaction): BoxItem {
  return {
    id: t.id,
    kind: "spent",
    object: objectForSpend(t.category, t.merchant),
    title: t.merchant,
    date: t.date,
    amount: t.amount,
    weight: t.amount,
    transactionId: t.id,
  };
}

function bundleSpent(list: Transaction[], object: BoxObject, index: number): BoxItem {
  if (list.length === 1) return singleSpent(list[0]);
  const amount = list.reduce((sum, t) => sum + t.amount, 0);
  const sameMerchant = list.every((t) => t.merchant === list[0].merchant);
  return {
    id: `spent_${object}_${index}`,
    kind: "spent",
    object,
    title: `${sameMerchant ? list[0].merchant : CATEGORY_LABEL[list[0].category]} ${list.length}번`,
    date: null,
    amount,
    weight: amount,
  };
}

/** 쓴 돈: 큰 지출은 하나씩, 작은 지출은 같은 물건끼리 묶는다 */
function spentItems(transactions: Transaction[], capacity: number): BoxItem[] {
  let single = capacity * MIN_SHARE;
  let bundle = capacity * 0.035;
  for (;;) {
    const items = transactions.filter((t) => t.amount >= single).map(singleSpent);
    const small = new Map<BoxObject, Transaction[]>();
    for (const t of transactions) {
      if (t.amount >= single) continue;
      const object = objectForSpend(t.category, t.merchant);
      small.set(object, [...(small.get(object) ?? []), t]);
    }
    for (const [object, list] of small) {
      let group: Transaction[] = [];
      let sum = 0;
      let index = 0;
      for (const t of list) {
        if (group.length > 0 && sum + t.amount > bundle) {
          items.push(bundleSpent(group, object, index++));
          group = [];
          sum = 0;
        }
        group.push(t);
        sum += t.amount;
      }
      if (group.length > 0) items.push(bundleSpent(group, object, index));
    }
    if (items.length <= MAX_SPENT || single > capacity) return items.sort(byWeight);
    single *= 1.5;
    bundle *= 1.4;
  }
}

/** 남은 날 생활비: 날짜 순서로 나누고, 물건은 평소 많이 쓰는 카테고리 비율대로 섞는다 */
function routineItems(
  total: number,
  byCategory: Partial<Record<Category, number>>,
  from: ISODate,
  to: ISODate,
  capacity: number,
): BoxItem[] {
  const days = diffDays(to, from) + 1;
  if (total <= 0 || days <= 0) return [];
  const count = Math.max(1, Math.min(days, MAX_ROUTINE, Math.floor(total / (capacity * MIN_SHARE))));
  const shares = (Object.entries(byCategory) as [Category, number][]).filter(([, v]) => v > 0);
  const sum = shares.reduce((acc, [, v]) => acc + v, 0);
  const used = new Map<Category, number>();

  const items: BoxItem[] = [];
  let paid = 0;
  for (let i = 0; i < count; i++) {
    const start = addDays(from, Math.floor((days * i) / count));
    const end = addDays(from, Math.floor((days * (i + 1)) / count) - 1);
    const until = Math.round((total * (diffDays(end, from) + 1)) / days);
    const next = shares.reduce<{ category: Category; lack: number }>(
      (best, [category, value]) => {
        const lack = (value / sum) * (i + 1) - (used.get(category) ?? 0);
        return lack > best.lack ? { category, lack } : best;
      },
      { category: "etc", lack: -Infinity },
    );
    used.set(next.category, (used.get(next.category) ?? 0) + 1);
    const { d: first } = parseISODate(start);
    const { d: last } = parseISODate(end);
    items.push({
      id: `routine_${start}`,
      kind: "routine",
      object: objectForSpend(next.category, ""),
      title: first === last ? `${first}일 생활비` : `${first}~${last}일 생활비`,
      date: start === end ? start : null,
      amount: until - paid,
      weight: until - paid,
    });
    paid = until;
  }
  return items;
}

/** 상자보다 너무 큰 물건은 같은 물건 여러 개로 나눠 그린다 */
function splitLarge(items: BoxItem[], capacity: number): BoxItem[] {
  return items.flatMap((item) => {
    const pieces = Math.ceil(item.weight / (capacity * MAX_SHARE));
    if (pieces <= 1) return [item];
    return Array.from({ length: pieces }, (_, i) => ({ ...item, id: `${item.id}#${i}`, weight: item.weight / pieces }));
  });
}

function leftItems(balance: number, treat: Treat | null, capacity: number): BoxItem[] {
  if (balance <= 0 || !treat) return [];
  const price = treat.object === "chicken" ? CHICKEN_PRICE : COFFEE_PRICE;
  const count = Math.min(treat.count, MAX_LEFT);
  // 너무 많으면 24개만 그리고, 남는 돈 전체를 24개로 나눠 그만큼 크게 그린다
  const weight = treat.count > MAX_LEFT ? balance / MAX_LEFT : price;
  return Array.from({ length: count }, (_, i) => ({
    id: `left_${i}`,
    kind: "left" as const,
    object: treat.object,
    title: "남는 돈",
    date: null,
    amount: balance,
    weight: Math.max(weight, capacity * MIN_SHARE),
  }));
}

function fixedItem({ date, expense }: { date: ISODate; expense: FixedExpense }): BoxItem {
  return {
    id: `fixed_${expense.id}_${date}`,
    kind: "fixed",
    object: objectForSpend(expense.category, expense.title),
    title: expense.title,
    date,
    amount: expense.amount,
    weight: expense.amount,
  };
}

function eventItem(event: CalendarEvent): BoxItem {
  const items = event.prediction?.items ?? [];
  const amount = event.prediction ? predictionTotal(event.prediction) : 0;
  return {
    id: `event_${event.id}`,
    kind: "event",
    object: objectForEvent(event.title, event.eventType, items),
    title: event.title,
    date: event.startDate,
    amount,
    weight: amount,
    eventId: event.id,
  };
}

/** 하루에 쓴 돈과, 그날 나갈 일정과 고정 지출을 물건으로 */
export function dayBoxItems(
  data: AppData,
  date: ISODate,
  today: ISODate,
  fixedExpenses: FixedExpense[] = [],
): BoxItem[] {
  const spent = data.transactions.filter((t) => t.date === date).map(singleSpent);
  if (date < today) return spent;
  const events = data.events.filter((e) => e.prediction && e.startDate === date && isUpcoming(data, e, today));
  const fixed = remainingFixedExpenses(data, monthKey(date), today, fixedExpenses).filter((f) => f.date === date);
  return [...spent, ...events.map(eventItem), ...fixed.map(fixedItem)];
}

/** forecast와 같은 달의 상자. extraEvent는 아직 저장하지 않은 일정(일정 추가 화면)이고, forecast에도 들어 있어야 한다 */
export function buildMonthBox(
  data: AppData,
  forecast: MonthForecast,
  today: ISODate,
  options: { fixedExpenses?: FixedExpense[]; extraEvent?: EventPrediction | null } = {},
): MonthBox {
  const { fixedExpenses = [], extraEvent = null } = options;
  const { month, projectedBalance: balance } = forecast;
  const current = month === monthKey(today);
  const used = forecast.spent + forecast.routineProjected + forecast.eventsProjected;
  const capacity = Math.max(forecast.budget, 1);
  // 예산을 넘겼으면 쓴 돈 전체를 기준으로 묶어야 물건이 너무 많아지지 않는다
  const scale = Math.max(capacity, used);

  const spent = spentItems(
    data.transactions.filter((t) => t.amount > 0 && monthKey(t.date) === month && t.date <= today),
    scale,
  );

  const fixed = remainingFixedExpenses(data, month, today, fixedExpenses).map(fixedItem);

  const routineByCategory = { ...forecast.routineByCategory };
  for (const { expense } of remainingFixedExpenses(data, month, today, fixedExpenses)) {
    routineByCategory[expense.category] = (routineByCategory[expense.category] ?? 0) - expense.amount;
  }
  const fixedTotal = fixed.reduce((sum, i) => sum + i.amount, 0);
  const routine =
    month < monthKey(today)
      ? []
      : routineItems(
          forecast.routineProjected - fixedTotal,
          routineByCategory,
          current ? addDays(today, 1) : monthStart(month),
          monthEnd(month),
          scale,
        );

  const events = data.events
    .filter((e) => e.prediction && monthKey(e.startDate) === month && isUpcoming(data, e, today))
    .map(eventItem);

  const later = [...routine, ...fixed, ...events]
    .filter((i) => i.amount > 0)
    .sort((a, b) => (a.date ?? a.id.slice(-10)).localeCompare(b.date ?? b.id.slice(-10)) || a.id.localeCompare(b.id));

  if (extraEvent && monthKey(extraEvent.startDate) === month && extraEvent.startDate >= today) {
    const amount = predictionTotal(extraEvent);
    if (amount > 0) {
      later.push({
        id: NEW_EVENT_ID,
        kind: "event",
        object: objectForEvent(extraEvent.title, extraEvent.eventType, extraEvent.items),
        title: extraEvent.title,
        date: extraEvent.startDate,
        amount,
        weight: amount,
      });
    }
  }

  const treat = treatFor(balance);
  return {
    items: [...splitLarge(spent, scale), ...splitLarge(later, scale), ...leftItems(balance, treat, scale)],
    capacity,
    balance,
    treat,
  };
}

/** 상자 아래 띠에 처음 보여 줄 물건: 가장 가까운 일정, 없으면 가까운 고정 지출, 없으면 마지막에 쓴 돈 */
export function defaultBoxItem(items: BoxItem[]): BoxItem | null {
  const soonest = (kind: BoxItemKind) =>
    items.filter((i) => i.kind === kind).sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""))[0];
  const lastSpent = items.filter((i) => i.kind === "spent" && i.date).sort((a, b) => b.date!.localeCompare(a.date!))[0];
  return soonest("event") ?? soonest("fixed") ?? lastSpent ?? items[0] ?? null;
}

export interface BoxMessage {
  /** 위에 작게 쓰는 문장 */
  lead: string;
  /** 크게 쓰는 문장 */
  main: string;
}

/** 상자 위에 번갈아 보여 줄 문구. 첫 번째는 금액, 두 번째는 치킨이나 커피에 빗댄 말 */
export function boxMessages(data: AppData, forecast: MonthForecast): BoxMessage[] {
  const { projectedBalance: balance, month, budget } = forecast;
  const monthName = `${Number(month.slice(5))}월`;
  if (forecast.spent + forecast.routineProjected + forecast.eventsProjected === 0) {
    const lead = data.transactions.length === 0 ? "아직 적은 지출이 없어요" : `${monthName}에는 아직 쓸 돈이 없어요`;
    return [{ lead, main: `${formatWon(budget)} 그대로` }];
  }

  const lead = `이대로 쓰면 ${monthName} 말에`;
  const treat = treatFor(balance);
  if (balance < 0) {
    const messages = [{ lead, main: `${formatWon(-balance)} 모자라요` }];
    if (treat) messages.push({ lead: "예산에 맞추려면", main: `${treatText(treat)} 참아야 해요` });
    return messages;
  }
  const messages = [{ lead, main: balance === 0 ? "예산에 딱 맞아요" : `${formatWon(balance)} 남아요` }];
  if (treat) {
    messages.push({
      lead: `${monthName} 말까지 쓸 돈을 빼고도`,
      main: `${treatText(treat)} 더 ${treat.object === "chicken" ? "시켜도" : "마셔도"} 돼요`,
    });
  }
  return messages;
}

/** "치킨 2마리", "커피 3잔" */
export function treatText(treat: Treat): string {
  return treat.object === "chicken" ? `치킨 ${treat.count}마리` : `커피 ${treat.count}잔`;
}

export interface EventDrop {
  /** 새로 떨어뜨릴 물건 */
  falling: BoxItem[];
  /** 이미 쌓인 남는 돈 물건 가운데 그대로 둘 개수. 나머지는 새 일정에 자리를 내준다 */
  keepLeft: number;
}

/**
 * 이미 쌓인 상자(before)에 새 일정만 떨어뜨려 after를 만드는 방법.
 * 예산을 넘기거나 떨어뜨릴 일정이 없으면 null이고, 그때는 after를 처음부터 쌓는다.
 */
export function planEventDrop(before: MonthBox, after: MonthBox): EventDrop | null {
  const event = after.items.filter((i) => i.id.startsWith(NEW_EVENT_ID));
  if (event.length === 0 || before.balance < 0 || after.balance < 0) return null;
  const left = before.items.filter((i) => i.kind === "left");
  const next = after.items.filter((i) => i.kind === "left");
  if (left.length === 0 || left[0].object !== next[0]?.object) {
    return { falling: [...event, ...(left.length === 0 ? [] : next)], keepLeft: 0 };
  }
  if ((before.treat?.count ?? 0) <= MAX_LEFT) return { falling: event, keepLeft: next.length };
  // 24개로 줄여 그린 상자는 하나가 치킨 한 마리 값보다 크므로, 남는 돈에 맞는 개수를 다시 센다
  return { falling: event, keepLeft: Math.floor(after.balance / (before.balance / MAX_LEFT)) };
}

/** 새 일정을 넣으면 월말에 얼마가 남는지. 화면에 세 줄로 쓴다 */
export function eventImpact(before: MonthBox, after: MonthBox, month: string): BoxMessage & { detail: string } {
  const same = before.balance === after.balance;
  const { balance } = after;
  const lead = `이 일정을 ${same ? "넣어도" : "넣으면"} ${Number(month.slice(5))}월 말에`;
  if (balance < 0) {
    return {
      lead,
      main: `${formatWon(-balance)} 모자라요`,
      detail: after.treat ? `예산에 맞추려면 ${treatText(after.treat)} 참아야 해요` : "예산을 아주 조금 넘어요",
    };
  }
  if (balance === 0) return { lead, main: "예산에 딱 맞아요", detail: "남는 돈도 모자란 돈도 없어요" };
  const main = `${formatWon(balance)} 남아요`;
  if (same) return { lead, main, detail: "남는 돈은 그대로예요" };
  if (!after.treat) return { lead, main, detail: "남는 돈이 커피 한 잔 값도 안 돼요" };
  const now = treatText(after.treat);
  const was = before.treat ? treatText(before.treat) : "";
  if (was === now) return { lead, main, detail: `남는 돈은 여전히 ${now} 값이에요` };
  return { lead, main, detail: `남는 돈이 ${was} 값에서 ${now} 값으로 줄어요` };
}
