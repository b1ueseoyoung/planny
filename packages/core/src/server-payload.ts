// 일정과 거래를 서버가 받는 요청 본문으로 바꾼다. 웹과 앱이 같은 모양으로 보내야 해서 여기에 둔다.

import type { CalendarEvent, Transaction } from "./types";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 서버가 만든 id인지. 기기에서 만든 임시 id(evt_…, tx_…)나 샘플 데이터면 false */
export function isServerId(id: string): boolean {
  return UUID_PATTERN.test(id);
}

export function toEventBody(event: Omit<CalendarEvent, "id">) {
  return {
    title: event.title,
    startDate: event.startDate,
    endDate: event.endDate,
    eventType: event.eventType,
    location: event.location,
    people: event.people ?? [],
    prediction: event.prediction,
    source: event.source,
  };
}

export function toTransactionBody(tx: Omit<Transaction, "id">) {
  return {
    date: tx.date,
    amount: tx.amount,
    category: tx.category,
    merchant: tx.merchant,
    eventId: tx.eventId && isServerId(tx.eventId) ? tx.eventId : null,
  };
}
