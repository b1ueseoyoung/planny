import assert from "node:assert/strict";
import test from "node:test";
import type { AppData, CalendarEvent, EventPrediction } from "@planny/core/types";
import { parseExpenseText } from "@planny/core/expense-paste";
import { extractCreateEventText } from "@planny/core/assistant/engine";
import { respondToChat } from "../src/lib/assistant";
import { exportEventsToIcs, parseIcsEvents } from "@planny/core/ics";
import { expandRecurringPrediction } from "@planny/core/recurrence";

test("한국 카드 승인 문자 여러 건에서 날짜·가맹점·금액·카테고리·같은 날 일정을 자동 추출하고 취소 건은 제외한다", () => {
  const events: Pick<CalendarEvent, "id" | "title" | "startDate" | "endDate" | "location">[] = [
    {
      id: "ev-seongsu",
      title: "성수동 친구 모임",
      startDate: "2026-07-18",
      endDate: "2026-07-18",
      location: "성수동",
    },
  ];

  const sms = `[Web발신]
신한카드(4123) 승인 홍*동
15,800원 일시불
07/18 14:20
스타벅스 성수점
누적 312,000원

[Web발신]
KB국민카드 승인취소
15,800원
스타벅스 성수점

[Web발신]
삼성카드 승인 07/19 20:10
24,000원 일시불
배달의민족`;

  const result = parseExpenseText(sms, "2026-07-20", events);
  assert.equal(result.skippedCancelled, 1);
  assert.equal(result.items.length, 2);

  assert.equal(result.items[0].date, "2026-07-18");
  assert.equal(result.items[0].amount, 15_800);
  assert.equal(result.items[0].merchant, "스타벅스 성수점");
  assert.equal(result.items[0].category, "cafe");
  assert.equal(result.items[0].eventId, "ev-seongsu");

  assert.equal(result.items[1].date, "2026-07-19");
  assert.equal(result.items[1].amount, 24_000);
  assert.equal(result.items[1].category, "delivery");
  assert.equal(result.items[1].eventId, undefined);
});

test("간단한 여러 줄 지출 메모도 각 줄의 금액과 사용처로 분리해 추출한다", () => {
  const result = parseExpenseText("스타벅스 5,500원\n카카오T 택시 12,400원", "2026-07-20");
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].amount, 5_500);
  assert.equal(result.items[0].category, "cafe");
  assert.equal(result.items[1].amount, 12_400);
  assert.equal(result.items[1].category, "transport");
});

test("액션형 /chat이 일정 추가 요청을 감지해 예상 지출과 월말 예산 영향을 계산해 준다", async () => {
  assert.equal(
    extractCreateEventText("다음 주 토요일 민지랑 성수동 저녁 일정 추가해 줘"),
    "다음 주 토요일 민지랑 성수동 저녁",
  );
  assert.equal(extractCreateEventText("일정은 어떻게 추가해?"), null);
  assert.equal(extractCreateEventText("민지 언제 만났지?"), null);

  const data: AppData = {
    userName: "서영",
    budget: 1_000_000,
    transactions: [],
    events: [],
  };

  const prevProvider = process.env.AI_PROVIDER;
  process.env.AI_PROVIDER = "rules";
  try {
    const res = await respondToChat({
      question: "7월 25일 민지랑 성수동 친구 모임 일정 추가해 줘",
      today: "2026-07-20",
      data,
    });
    assert.equal(res.intent, "create_event");
    assert.ok(res.suggestedEvent);
    assert.equal(res.suggestedEvent.prediction.startDate, "2026-07-25");
    assert.equal(res.suggestedEvent.prediction.location, "성수동");
    assert.ok(res.suggestedEvent.estimatedTotal > 0);
    assert.equal(
      res.suggestedEvent.projectedBalanceAfter,
      res.suggestedEvent.projectedBalanceBefore - res.suggestedEvent.estimatedTotal,
    );
  } finally {
    if (prevProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = prevProvider;
  }
});

test(".ics 캘린더 파서가 줄 접기·종일 exclusive DTEND·UTC KST 변환을 처리하고 내보내기와 왕복 일치한다", () => {
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:trip-1",
    "DTSTART;VALUE=DATE:20260805",
    "DTEND;VALUE=DATE:20260808",
    "SUMMARY:부산 2박 3일",
    "  여름 휴가",
    "LOCATION:부산\\, 해운대",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:dinner-1",
    "DTSTART:20260810T100000Z",
    "DTEND:20260810T120000Z",
    "SUMMARY:팀 회식",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  const parsed = parseIcsEvents(ics);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].title, "부산 2박 3일 여름 휴가");
  assert.equal(parsed[0].startDate, "2026-08-05");
  assert.equal(parsed[0].endDate, "2026-08-07"); // exclusive DTEND 08-08 → inclusive 08-07
  assert.equal(parsed[0].location, "부산, 해운대");
  assert.equal(parsed[1].startDate, "2026-08-10");

  // export → parse 왕복
  const exported = exportEventsToIcs([
    {
      id: "ev-1",
      title: "성수동 모임",
      startDate: "2026-08-15",
      endDate: "2026-08-16",
      eventType: "friends",
      location: "성수동",
      prediction: null,
      source: "mock",
    },
  ]);
  const roundTrip = parseIcsEvents(exported);
  assert.equal(roundTrip.length, 1);
  assert.equal(roundTrip[0].title, "성수동 모임");
  assert.equal(roundTrip[0].startDate, "2026-08-15");
  assert.equal(roundTrip[0].endDate, "2026-08-16");
  assert.equal(roundTrip[0].location, "성수동");
});

test("반복 일정 전개가 매주·격주·매달(말일 클램핑 포함)과 여러 날 기간을 정확히 유지한다", () => {
  const base: EventPrediction = {
    title: "월말 가족 식사",
    startDate: "2026-01-31",
    endDate: "2026-02-01", // 1박 2일(기간 1일 차이)
    eventType: "family",
    location: null,
    items: [{ category: "meal", label: "식사", amount: 50_000 }],
    reasons: [],
    savingTips: [],
  };

  const weekly = expandRecurringPrediction(base, "weekly", 3);
  assert.deepEqual(
    weekly.map((p) => p.startDate),
    ["2026-01-31", "2026-02-07", "2026-02-14"],
  );
  assert.equal(weekly[1].endDate, "2026-02-08");

  const monthly = expandRecurringPrediction(base, "monthly", 3);
  assert.deepEqual(
    monthly.map((p) => p.startDate),
    ["2026-01-31", "2026-02-28", "2026-03-31"],
  );
  assert.equal(monthly[1].endDate, "2026-03-01");
});
