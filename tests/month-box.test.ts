import assert from "node:assert/strict";
import test from "node:test";
import { addDays, dayLineKo } from "@planny/core/date";
import { computeMonthForecast, dailySpend, routineDailyTotal } from "@planny/core/forecast";
import { createMockData } from "@planny/core/mock-data";
import {
  boxMessages,
  buildMonthBox,
  dayBoxItems,
  defaultBoxItem,
  eventImpact,
  objectForEvent,
  objectForSpend,
  planEventDrop,
  treatFor,
  type BoxItem,
} from "@planny/core/month-box";
import {
  CATEGORIES,
  type AppData,
  type EventPrediction,
  type FixedExpense,
  type Transaction,
} from "@planny/core/types";

const FIXED: FixedExpense[] = [
  { id: "phone", title: "통신비", amount: 55_000, category: "subscription", billingDay: 27, active: true },
  { id: "rent", title: "월세", amount: 450_000, category: "etc", billingDay: 28, active: true },
];

function tx(id: string, amount: number, over: Partial<Transaction> = {}): Transaction {
  return { id, date: "2026-12-05", amount, category: "meal", merchant: "국밥집", ...over };
}

function book(transactions: Transaction[], budget = 1_200_000): AppData {
  return { userName: "나", budget, transactions, events: [] };
}

/** 나눠 그린 조각은 한 번만 센다 */
function total(items: BoxItem[], kinds: BoxItem["kind"][]): number {
  const seen = new Map(items.filter((i) => kinds.includes(i.kind)).map((i) => [i.id.split("#")[0], i.amount]));
  return [...seen.values()].reduce((a, b) => a + b, 0);
}

test("한 달 어느 날이든 물건 금액의 합이 예측 금액과 1원도 다르지 않다", () => {
  for (const day of ["2026-12-01", "2026-12-09", "2026-12-23", "2026-12-31", "2027-02-28"]) {
    for (const fixedExpenses of [[], FIXED]) {
      const data = createMockData(day);
      for (const month of [day.slice(0, 7), "2027-03"]) {
        const forecast = computeMonthForecast(data, month, day, { fixedExpenses, adjustments: { delivery: 0.3 } });
        const { items } = buildMonthBox(data, forecast, day, { fixedExpenses });
        assert.equal(total(items, ["spent"]), forecast.spent, `${day} ${month} 쓴 돈`);
        assert.equal(total(items, ["routine", "fixed"]), forecast.routineProjected, `${day} ${month} 생활비`);
        assert.equal(total(items, ["event"]), forecast.eventsProjected, `${day} ${month} 일정`);
        const drawn = items.filter((i) => i.kind !== "left").reduce((sum, i) => sum + i.weight, 0);
        const used = forecast.spent + forecast.routineProjected + forecast.eventsProjected;
        assert.ok(Math.abs(drawn - used) < 1, `${day} ${month} 넓이`);
        assert.equal(new Set(items.map((i) => i.id)).size, items.length, "id가 겹치지 않는다");
      }
    }
  }
});

test("지출이 아주 많아도 물건 수는 넘치지 않고, 작은 지출은 같은 물건끼리 묶인다", () => {
  const many = Array.from({ length: 400 }, (_, i) =>
    tx(`t${i}`, 1_500 + (i % 9) * 700, i % 2 ? { category: "transport", merchant: "지하철·버스" } : { category: "cafe", merchant: `카페 ${i}` }),
  );
  const data = book(many);
  const forecast = computeMonthForecast(data, "2026-12", "2026-12-23");
  const spent = buildMonthBox(data, forecast, "2026-12-23").items.filter((i) => i.kind === "spent");
  assert.ok(spent.length <= 40, `물건 ${spent.length}개`);
  assert.equal(total(spent, ["spent"]), forecast.spent);
  assert.match(spent.find((i) => i.object === "bus")!.title, /^지하철·버스 \d+번$/);
  assert.match(spent.find((i) => i.object === "coffee")!.title, /^카페·간식 \d+번$/);
});

test("월세처럼 큰 지출은 여러 개로 나눠 그리고, 눌렀을 때 금액은 전체를 보여 준다", () => {
  const data = book([tx("rent", 500_000, { category: "etc", merchant: "월세" })]);
  const forecast = computeMonthForecast(data, "2026-12", "2026-12-31");
  const pieces = buildMonthBox(data, forecast, "2026-12-31").items.filter((i) => i.kind === "spent");
  assert.equal(pieces.length, 3);
  assert.ok(pieces.every((p) => p.amount === 500_000 && p.transactionId === "rent"));
});

test("남는 치킨은 버림, 참아야 할 치킨은 올림이라 실제보다 좋게 말하지 않는다", () => {
  assert.deepEqual(treatFor(77_408), { object: "chicken", count: 2 });
  assert.deepEqual(treatFor(28_999), { object: "coffee", count: 6 });
  assert.equal(treatFor(4_499), null);
  assert.equal(treatFor(0), null);
  assert.deepEqual(treatFor(-35_000), { object: "chicken", count: 2 });
  assert.deepEqual(treatFor(-1), { object: "coffee", count: 1 });
});

test("문구는 남을 때, 모자랄 때, 처음 쓸 때 모두 뜻이 통한다", () => {
  const data = book([tx("a", 100_000)]);
  const base = computeMonthForecast(data, "2026-12", "2026-12-31");
  assert.deepEqual(boxMessages(data, { ...base, projectedBalance: 77_408 }), [
    { lead: "이대로 쓰면 12월 말에", main: "77,408원 남아요" },
    { lead: "12월 말까지 쓸 돈을 빼고도", main: "치킨 2마리 더 시켜도 돼요" },
  ]);
  assert.deepEqual(boxMessages(data, { ...base, projectedBalance: 12_000 })[1].main, "커피 2잔 더 마셔도 돼요");
  assert.deepEqual(boxMessages(data, { ...base, projectedBalance: -35_000 }), [
    { lead: "이대로 쓰면 12월 말에", main: "35,000원 모자라요" },
    { lead: "예산에 맞추려면", main: "치킨 2마리 참아야 해요" },
  ]);
  assert.deepEqual(boxMessages(data, { ...base, projectedBalance: 0 }), [
    { lead: "이대로 쓰면 12월 말에", main: "예산에 딱 맞아요" },
  ]);
  const empty = book([]);
  const start = computeMonthForecast(empty, "2026-12", "2026-12-23");
  assert.deepEqual(boxMessages(empty, start), [{ lead: "아직 적은 지출이 없어요", main: "1,200,000원 그대로" }]);
});

test("예산을 넘기면 남는 돈 물건이 없다", () => {
  const data = book([tx("a", 90_000), tx("b", 40_000)], 100_000);
  const forecast = computeMonthForecast(data, "2026-12", "2026-12-31");
  const box = buildMonthBox(data, forecast, "2026-12-31");
  assert.equal(box.balance, -30_000);
  assert.equal(box.items.filter((i) => i.kind === "left").length, 0);
});

test("아직 저장하지 않은 일정을 넣으면 남는 치킨이 줄어든다", () => {
  const today = "2026-12-23";
  const data = createMockData(today);
  const before = computeMonthForecast(data, "2026-12", today);
  const extraEvent = {
    title: "금요일 저녁 회사 회식",
    startDate: "2026-12-25",
    endDate: "2026-12-25",
    eventType: "work" as const,
    location: null,
    items: [{ category: "meal" as const, label: "회식", amount: 42_000 }],
    reasons: [],
    savingTips: [],
  };
  const after = computeMonthForecast(data, "2026-12", today, { extraEvent });
  const left = (f: typeof before, extra: typeof extraEvent | null) =>
    buildMonthBox(data, { ...f, projectedBalance: f === before ? 77_408 : 35_408 }, today, { extraEvent: extra }).items;
  assert.equal(left(before, null).filter((i) => i.kind === "left").length, 2);
  const items = left(after, extraEvent);
  assert.equal(items.filter((i) => i.kind === "left").length, 1);
  assert.equal(items.find((i) => i.id === "event_new")?.object, "beer");
});

test("모든 카테고리와 일정에 어울리는 물건이 있다", () => {
  for (const category of CATEGORIES) assert.ok(objectForSpend(category, ""));
  assert.equal(objectForSpend("delivery", "교촌치킨"), "chicken");
  assert.equal(objectForSpend("transport", "카카오T 택시"), "taxi");
  assert.equal(objectForSpend("grocery", "GS25"), "riceball");
  assert.equal(objectForSpend("grocery", "동네 마트"), "grocery");
  assert.equal(objectForEvent("홍대 친구 생일 모임", "friends", []), "cake");
  assert.equal(objectForEvent("부산 여행", "travel", []), "suitcase");
  assert.equal(objectForEvent("약속", "other", [{ category: "culture", label: "표", amount: 1 }]), "ticket");
});

test("띠에 처음 보여 줄 물건은 가장 가까운 일정이다", () => {
  const today = "2026-12-23";
  const data = createMockData(today);
  const forecast = computeMonthForecast(data, "2026-12", today, { fixedExpenses: FIXED });
  const item = defaultBoxItem(buildMonthBox(data, forecast, today, { fixedExpenses: FIXED }).items);
  assert.equal(item?.kind, "event");
  assert.equal(defaultBoxItem([]), null);
});

test("하루 물건의 합은 달력 칸의 금액과 같다 (앞으로 올 날은 평소 생활비를 더한 값)", () => {
  const today = "2026-12-23";
  const data = createMockData(today);
  for (let i = -30; i <= 40; i++) {
    const date = addDays(today, i);
    const [day] = dailySpend(data, date, date, today, FIXED);
    const sum = dayBoxItems(data, date, today, FIXED).reduce((acc, item) => acc + item.amount, 0);
    const routine = date > today ? routineDailyTotal(data, today, FIXED) : 0;
    assert.ok(Math.abs(day.amount - sum - routine) < 1, `${date} 칸 ${day.amount} 물건 ${sum}`);
  }
});

test("날짜 줄은 오늘에서 얼마나 떨어졌는지 함께 말한다", () => {
  const today = "2026-12-23";
  assert.equal(dayLineKo("2026-12-23", today), "23일 수요일, 오늘");
  assert.equal(dayLineKo("2026-12-26", today), "26일 토요일, 3일 뒤");
  assert.equal(dayLineKo("2026-12-22", today), "22일 화요일, 어제");
  assert.equal(dayLineKo("2027-01-02", today), "1월 2일 토요일, 10일 뒤");
});

function dinner(amount: number, startDate = "2026-12-25"): EventPrediction {
  return {
    title: "금요일 저녁 회사 회식",
    startDate,
    endDate: startDate,
    eventType: "work",
    location: null,
    people: [],
    items: [{ category: "meal", label: "회식비", amount }],
    reasons: [],
    savingTips: [],
  };
}

/** 새 일정을 넣기 전과 뒤의 상자 */
function around(data: AppData, extraEvent: EventPrediction, today = "2026-12-23") {
  const month = extraEvent.startDate.slice(0, 7);
  const before = buildMonthBox(data, computeMonthForecast(data, month, today), today);
  const after = buildMonthBox(data, computeMonthForecast(data, month, today, { extraEvent }), today, { extraEvent });
  return { before, after, plan: planEventDrop(before, after), impact: eventImpact(before, after, month) };
}

test("새 일정은 이미 쌓인 상자에 그 물건만 떨어지고, 줄어든 만큼 점선 물건이 빠진다", () => {
  const data = createMockData("2026-12-23");
  for (const amount of [5_000, 42_000, 180_000, 300_000]) {
    const { before, after, plan } = around(data, dinner(amount));
    assert.ok(plan);
    assert.ok(plan.falling.every((i) => i.id.startsWith("event_new")));
    assert.equal(Math.round(plan.falling.reduce((sum, i) => sum + i.weight, 0)), amount);
    assert.equal(plan.keepLeft, after.treat!.count);
    assert.ok(plan.keepLeft <= before.treat!.count);
    const rest = (items: BoxItem[]) => items.filter((i) => i.kind !== "left" && !i.id.startsWith("event_new"));
    assert.deepEqual(rest(before.items), rest(after.items));
  }
});

test("24개로 줄여 그린 상자도 남는 돈에 맞게 점선 물건을 뺀다", () => {
  const data = book([tx("a", 100_000)], 5_000_000);
  const { before, plan } = around(data, dinner(1_000_000));
  const one = before.balance / 24;
  assert.ok(plan && plan.keepLeft < 24);
  assert.ok(plan.keepLeft * one <= before.balance - 1_000_000);
  assert.ok((plan.keepLeft + 1) * one > before.balance - 1_000_000);
});

test("치킨 값이 안 남으면 점선 치킨이 커피로 바뀌고, 예산을 넘기면 처음부터 다시 쌓는다", () => {
  const data = book([tx("a", 60_000, { date: "2026-12-23" })], 100_000);
  const today = "2026-12-31";
  const { plan } = around(data, dinner(20_000, today), today);
  assert.equal(plan?.keepLeft, 0);
  assert.deepEqual([...new Set(plan?.falling.map((i) => i.object))], ["beer", "coffee"]);
  assert.equal(around(data, dinner(90_000, today), today).plan, null);
});

test("새 일정을 넣었을 때의 문구는 남는 돈과 빗댄 말을 함께 바꾼다", () => {
  const today = "2026-12-31";
  const data = book([tx("a", 40_000)], 160_000);
  const say = (amount: number, date = today) => {
    const { lead, main, detail } = around(data, dinner(amount, date), today).impact;
    return `${lead} ${main}. ${detail}`;
  };
  assert.equal(say(42_000), "이 일정을 넣으면 12월 말에 78,000원 남아요. 남는 돈이 치킨 4마리 값에서 치킨 2마리 값으로 줄어요");
  assert.equal(say(1_000), "이 일정을 넣으면 12월 말에 119,000원 남아요. 남는 돈은 여전히 치킨 4마리 값이에요");
  assert.equal(say(110_000), "이 일정을 넣으면 12월 말에 10,000원 남아요. 남는 돈이 치킨 4마리 값에서 커피 2잔 값으로 줄어요");
  assert.equal(say(119_000), "이 일정을 넣으면 12월 말에 1,000원 남아요. 남는 돈이 커피 한 잔 값도 안 돼요");
  assert.equal(say(120_000), "이 일정을 넣으면 12월 말에 예산에 딱 맞아요. 남는 돈도 모자란 돈도 없어요");
  assert.equal(say(150_000), "이 일정을 넣으면 12월 말에 30,000원 모자라요. 예산에 맞추려면 치킨 2마리 참아야 해요");
  assert.equal(say(50_000, "2026-12-20"), "이 일정을 넣어도 12월 말에 120,000원 남아요. 남는 돈은 그대로예요");
});
