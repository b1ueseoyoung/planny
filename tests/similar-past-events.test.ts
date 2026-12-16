import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SimilarPastEvents } from "../src/components/events/SimilarPastEvents";
import { buildHistorySummary } from "@planny/core/history";
import type { AppData, CalendarEvent, EventPrediction } from "@planny/core/types";

const today = "2026-12-04";
const prediction: EventPrediction = {
  title: "성수 친구 모임", startDate: today, endDate: today,
  eventType: "friends", location: "성수", items: [], reasons: [], savingTips: [],
};

const past = (id: string, title: string, date: string, location: string, eventType: CalendarEvent["eventType"]): CalendarEvent => ({
  id, title, startDate: date, endDate: date, location, eventType, prediction: null, source: null,
});

const events: CalendarEvent[] = [
  past("old", "오래된 성수 약속", "2026-10-01", "성수동", "friends"),
  past("first", "최근 성수 전시", "2026-12-03", "성수동", "performance"),
  past("second", "성수 저녁", "2026-12-02", "성수", "friends"),
  past("third", "성수 가족 식사", "2026-12-01", "성수동", "family"),
  past("other", "홍대 친구 모임", "2026-12-03", "홍대", "friends"),
  past("unpaid", "지출 없는 성수 모임", "2026-12-03", "성수", "friends"),
  { ...past("ongoing", "진행 중인 성수 일정", "2026-12-03", "성수", "friends"), endDate: "2026-12-06" },
  past("future", "미래 성수 모임", "2026-12-05", "성수", "friends"),
];

const data: AppData = {
  userName: "샘플", budget: 300000, events,
  transactions: events.filter((event) => event.id !== "unpaid").map<AppData["transactions"][number]>((event) => ({
    id: `tx-${event.id}`, eventId: event.id, date: event.startDate,
    amount: event.id === "first" ? 12300 : 8000, category: "meal", merchant: "예시",
  })).concat([{ id: "extra", eventId: "first", date: "2026-12-03", amount: 1200, category: "meal", merchant: "예시" }]),
};

function render(input = prediction) {
  return renderToStaticMarkup(createElement(SimilarPastEvents, {
    prediction: input, history: buildHistorySummary(data, today),
  }));
}

test("같은 장소의 실제 지출을 최근순으로 최대 3건 표시한다", () => {
  const html = render();
  assert.equal((html.match(/<li\b/g) ?? []).length, 3);
  const titles = ["최근 성수 전시", "성수 저녁", "성수 가족 식사"];
  const positions = titles.map((title) => html.indexOf(title));
  assert.ok(positions[0] >= 0 && positions[0] < positions[1] && positions[1] < positions[2]);
  assert.match(html, /12월 3일/);
  assert.match(html, /실제 지출/);
  assert.match(html, /13,500원/);
  assert.doesNotMatch(html, /오래된 성수 약속|홍대 친구 모임|지출 없는 성수 모임|미래 성수 모임|진행 중인 성수 일정/);
});

test("장소 일치가 없거나 비어 있으면 일정 종류로 찾는다", () => {
  for (const location of ["부산", null, "동"]) {
    const html = render({ ...prediction, location });
    assert.match(html, /홍대 친구 모임/);
    assert.match(html, /성수 저녁/);
    assert.doesNotMatch(html, /최근 성수 전시|성수 가족 식사/);
  }
});

test("장소와 종류 모두 일치하는 기록이 없으면 카드를 숨긴다", () => {
  assert.equal(render({ ...prediction, location: "부산", eventType: "work" }), "");
});
