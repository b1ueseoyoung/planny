// 소비·일정 어시스턴트의 결정론적 계산 엔진 (브라우저·서버 공통 순수 함수)
// 원칙: 모든 금액·횟수·날짜·평균·잔액 계산은 반드시 여기서 코드로 수행한다.
// AI(Gemini/Claude)는 계산된 facts를 자연스럽게 설명할 뿐, 숫자를 새로 만들지 않는다.
import type { AppData, CalendarEvent, Category, EventType, ISODate, MonthKey } from "../types";
import { CATEGORY_LABEL, EVENT_TYPE_LABEL } from "../categories";
import { addMonths, dDayLabel, formatDateKo, formatMonthKo, monthEnd, monthKey, monthStart } from "../date";
import { formatCompact, formatWon } from "../format";
import { computeMonthForecast, predictionTotal } from "../forecast";
import { buildInsights, buildMonthComparison, buildNarrativeSummary, buildPredictionAccuracy } from "../insights";
import { spendWeather, WEATHER_LABEL, weekSummary } from "../home-summary";
import { josa } from "../korean";
import { buildSuggestions } from "../suggestions";
import type { AssistantContext, ChatLink, ComputedAnswer } from "./types";

const CATEGORY_KEYWORDS: [Category, RegExp][] = [
  ["delivery", /배달|배민|쿠팡이츠|요기요/],
  ["cafe", /카페|커피|디저트|간식|스타벅스|투썸|메가커피/],
  ["meal", /식사|밥|외식|식비|점심|저녁|아침|술|회식/],
  ["grocery", /장보기|마트|편의점|생필품|식재료/],
  ["transport", /교통|택시|지하철|버스|기차|ktx|항공|비행기|주유/i],
  ["lodging", /숙박|숙소|호텔|펜션|에어비앤비|리조트/],
  ["shopping", /쇼핑|옷|의류|화장품|올리브영|무신사|쿠팡/],
  ["culture", /문화|여가|영화|공연|전시|콘서트|뮤지컬|책|게임/],
  ["gift", /선물|경조사|축의금|조의금|생일\s*선물|용돈/],
  ["subscription", /정기결제|구독|넷플릭스|유튜브|통신비|월세/],
  ["etc", /기타/],
];

const EVENT_TYPE_KEYWORDS: [EventType, RegExp][] = [
  ["travel", /여행|트립|휴가|호캉스/],
  ["date", /데이트|기념일/],
  ["performance", /공연|전시|콘서트|뮤지컬|영화/],
  ["work", /회식|회사|워크숍|출장|팀\s*모임/],
  ["family", /가족|부모님|명절/],
  ["friends", /친구|모임|약속|동창|동기/],
];

const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, "");
const placeKey = (place: string) => place.trim().replace(/동$/, "");

function eventActualSpend(data: AppData, eventId: string): number {
  return data.transactions.filter((t) => t.eventId === eventId).reduce((sum, t) => sum + t.amount, 0);
}

function resolveTargetMonth(question: string, today: ISODate): { month: MonthKey; label: string } {
  const current = monthKey(today);
  if (/다음\s*달/.test(question)) {
    const next = addMonths(current, 1);
    return { month: next, label: `${Number(next.slice(5))}월(다음 달)` };
  }
  if (/지난\s*달|저번\s*달|전월/.test(question)) {
    const prev = addMonths(current, -1);
    return { month: prev, label: `${Number(prev.slice(5))}월(지난 달)` };
  }
  const explicit = question.match(/(\d{1,2})\s*월/);
  if (explicit) {
    const m = Number(explicit[1]);
    if (m >= 1 && m <= 12) {
      const year = today.slice(0, 4);
      const month = `${year}-${String(m).padStart(2, "0")}`;
      return { month, label: `${m}월` };
    }
  }
  return { month: current, label: "이번 달" };
}

/** 사용자 데이터에서 맞춤형 시작 질문 4개를 만든다 */
export function buildStarterQuestions(data: AppData, today: ISODate): string[] {
  const questions: string[] = [];

  // 1) 가장 최근 함께한 사람 질문
  const recentWithPerson = [...data.events]
    .filter((e) => e.people && e.people.length > 0)
    .sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
  if (recentWithPerson?.people?.[0]) {
    questions.push(`${recentWithPerson.people[0]} 언제 만났지?`);
  }

  // 2) 이번 달 예산 질문
  questions.push("이번 달 예산 괜찮아?");

  // 3) 최근 30일 최다 카테고리 질문
  const insights = buildInsights(data, today, 30);
  const topCat = insights.byCategory[0];
  if (topCat) {
    questions.push(`이번 달 ${CATEGORY_LABEL[topCat.category]}에 얼마나 썼어?`);
  } else {
    questions.push("배달에 얼마나 썼어?");
  }

  // 4) 절약 또는 장소 평균 질문
  questions.push("어떻게 줄이면 좋을까?");
  return questions.slice(0, 4);
}

/** 1) 함께한 사람 관련 질문 ("민지 언제 만났지?", "채연이랑 얼마 썼어?", "누구랑 제일 자주 만났어?") */
function tryAnswerPeople(question: string, ctx: AssistantContext): ComputedAnswer | null {
  const { data, today } = ctx;
  const knownPeople = [...new Set(data.events.flatMap((e) => e.people ?? []))]
    .filter((name) => name.trim().length > 0)
    .sort((a, b) => b.length - a.length);

  // 특정 인물이 질문에 포함된 경우
  const matchedPerson = knownPeople.find((name) => question.includes(name));
  if (matchedPerson) {
    const events = data.events
      .filter((e) => e.people?.includes(matchedPerson))
      .sort((a, b) => b.startDate.localeCompare(a.startDate));
    const past = events.filter((e) => e.endDate <= today);
    const upcoming = events.filter((e) => e.startDate > today).sort((a, b) => a.startDate.localeCompare(b.startDate));

    const totalActual = past.reduce((sum, e) => sum + eventActualSpend(data, e.id), 0);
    const totalPredictedUpcoming = upcoming.reduce(
      (sum, e) => sum + (e.prediction ? predictionTotal(e.prediction) : 0),
      0,
    );

    const parts: string[] = [];
    if (past.length > 0) {
      const latest = past[0];
      const latestSpend = eventActualSpend(data, latest.id);
      const spendPart = latestSpend > 0 ? ` (${formatWon(latestSpend)} 지출)` : "";
      parts.push(
        `${josa(matchedPerson, "과", "와")}는 총 ${past.length}번 만났고, 가장 최근에는 ${formatDateKo(latest.startDate)} '${latest.title}'${spendPart}에서 만났어요.`,
      );
      if (totalActual > 0) {
        const avg = Math.round(totalActual / past.length);
        parts.push(`함께한 일정에 총 ${formatWon(totalActual)}을 썼어요 (1회 평균 약 ${formatCompact(avg)}원).`);
      }
    } else {
      parts.push(`기록된 지난 일정 중에는 ${josa(matchedPerson, "과", "와")} 만난 내역이 아직 없어요.`);
    }

    if (upcoming.length > 0) {
      const next = upcoming[0];
      const pred = next.prediction ? ` (예상 ${formatCompact(predictionTotal(next.prediction))}원)` : "";
      parts.push(
        `다가오는 일정으로 ${formatDateKo(next.startDate)} (${dDayLabel(next.startDate, today)}) '${next.title}'${pred}이 잡혀 있어요.`,
      );
    }

    const links: ChatLink[] = [
      ...events.slice(0, 2).map((e) => ({ label: `${e.title} (${formatDateKo(e.startDate, false)})`, href: `/events/${e.id}` })),
      { label: `'${matchedPerson}' 전체 검색`, href: `/search?q=${encodeURIComponent(matchedPerson)}` },
    ];

    return {
      intent: "people",
      reply: parts.join(" "),
      facts: {
        person: matchedPerson,
        pastCount: past.length,
        latestMeeting: past[0]
          ? {
              title: past[0].title,
              date: past[0].startDate,
              dateLabel: formatDateKo(past[0].startDate),
              spent: eventActualSpend(data, past[0].id),
            }
          : null,
        totalActualSpent: totalActual,
        upcomingCount: upcoming.length,
        nextMeeting: upcoming[0]
          ? {
              title: upcoming[0].title,
              date: upcoming[0].startDate,
              dDay: dDayLabel(upcoming[0].startDate, today),
              predicted: upcoming[0].prediction ? predictionTotal(upcoming[0].prediction) : 0,
            }
          : null,
        totalPredictedUpcoming,
      },
      links,
      followUps: [
        "이번 달 예산 괜찮아?",
        "다가오는 큰 지출 뭐야?",
        knownPeople.find((p) => p !== matchedPerson)
          ? `${knownPeople.find((p) => p !== matchedPerson)} 언제 만났지?`
          : "누구랑 제일 자주 만났어?",
      ],
    };
  }

  // "누구랑 제일 자주 만났어?" / "누구랑 많이 썼어?"
  if (/누구랑|함께한\s*사람|언제\s*만났|만난\s*사람/.test(question)) {
    const byPerson = new Map<string, { count: number; total: number; latestDate: ISODate }>();
    for (const e of data.events) {
      const spend = eventActualSpend(data, e.id);
      for (const person of e.people ?? []) {
        const prev = byPerson.get(person) ?? { count: 0, total: 0, latestDate: e.startDate };
        byPerson.set(person, {
          count: prev.count + 1,
          total: prev.total + spend,
          latestDate: e.startDate > prev.latestDate ? e.startDate : prev.latestDate,
        });
      }
    }

    const ranking = [...byPerson.entries()]
      .map(([name, info]) => ({ name, ...info }))
      .sort((a, b) => b.count - a.count || b.total - a.total);

    if (ranking.length === 0) {
      return {
        intent: "people",
        reply: "함께한 사람이 기록된 일정이 아직 없어요. 일정을 추가할 때 '민지랑 성수동 저녁'처럼 이름을 적으면 자동으로 정리해 드려요.",
        facts: { ranking: [] },
        links: [{ label: "새 일정 추가하기", href: "/events/new" }],
        followUps: ["이번 달 예산 괜찮아?", "다가오는 일정 뭐야?"],
      };
    }

    const top = ranking[0];
    const summary = ranking
      .slice(0, 3)
      .map((r) => `${r.name} ${r.count}번${r.total > 0 ? `(${formatCompact(r.total)}원)` : ""}`)
      .join(", ");

    return {
      intent: "people",
      reply: `일정 기록 기준으로 ${josa(top.name, "과", "와")} 가장 자주 만났어요 (${top.count}번). 전체 순위는 ${summary} 순이에요.`,
      facts: { ranking: ranking.slice(0, 5) },
      links: [
        { label: `'${top.name}' 일정 보기`, href: `/search?q=${encodeURIComponent(top.name)}` },
        { label: "통합 검색 열기", href: "/search" },
      ],
      followUps: [`${top.name} 언제 만났지?`, "이번 달 예산 괜찮아?"],
    };
  }

  return null;
}

/** 2) 절약 방법·예산 조정 질문 ("어떻게 줄이면 돼?", "어디서 아낄 수 있어?") */
function tryAnswerSaving(question: string, ctx: AssistantContext): ComputedAnswer | null {
  if (!/줄이|줄여|아끼|아낄|절약|어떻게\s*(하면|관리|줄)|절감|팁/.test(question)) return null;

  const { data, today, fixedExpenses, monthlyBudgets, savedGoals, excludedCategories = [], dailyBaseline } = ctx;
  const { month, label } = resolveTargetMonth(question, today);
  const forecast = computeMonthForecast(data, month, today, {
    fixedExpenses,
    monthlyBudgets,
    adjustments: savedGoals?.[month],
    dailyBaseline,
  });
  const suggestions = buildSuggestions(forecast, excludedCategories).slice(0, 3);

  const upcomingWithTip = data.events
    .filter((e) => e.startDate >= today && e.prediction && e.prediction.savingTips.length > 0)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
  const eventTip = upcomingWithTip?.prediction?.savingTips.slice().sort((a, b) => b.amount - a.amount)[0];

  const predictedTotal = forecast.spent + forecast.routineProjected + forecast.eventsProjected;
  const remaining = forecast.projectedBalance;

  if (suggestions.length === 0 && !eventTip) {
    return {
      intent: "saving",
      reply: `${label}은 추가로 줄일 수 있는 변동 생활비 항목이 크지 않아요. 현재 예상 잔액은 ${formatWon(Math.abs(remaining))} ${remaining >= 0 ? "여유" : "초과"} 상태예요.`,
      facts: { month, budget: forecast.budget, remaining, suggestions: [] },
      links: [{ label: "예산 조정 시뮬레이터", href: `/simulate?month=${month}` }],
      followUps: ["이번 달 예산 괜찮아?", "다가오는 큰 지출 뭐야?"],
    };
  }

  const parts: string[] = [];
  if (remaining < 0) {
    parts.push(`${label}은 지금 추세라면 예산보다 ${formatWon(-remaining)} 넘칠 예상이에요.`);
  } else {
    parts.push(`${label}은 현재 ${formatWon(remaining)} 여유가 있지만, 아래처럼 줄이면 더 아낄 수 있어요.`);
  }

  if (suggestions.length > 0) {
    const list = suggestions.map((s) => `${s.label}(약 ${formatCompact(s.amount)}원 절약)`).join(", ");
    parts.push(`생활비에서는 ${list}을 추천해요.`);
  }
  if (upcomingWithTip && eventTip) {
    parts.push(
      `다가오는 '${upcomingWithTip.title}' 일정에서는 '${eventTip.label}'로 약 ${formatCompact(eventTip.amount)}원 더 아낄 수 있어요.`,
    );
  }

  const links: ChatLink[] = [{ label: "예산 조정해 보기", href: `/simulate?month=${month}` }];
  if (upcomingWithTip) {
    links.push({ label: `${upcomingWithTip.title} 상세 보기`, href: `/events/${upcomingWithTip.id}` });
  }

  return {
    intent: "saving",
    reply: parts.join(" "),
    facts: {
      month,
      monthLabel: label,
      budget: forecast.budget,
      predictedTotal,
      remaining,
      suggestions: suggestions.map((s) => ({ label: s.label, amount: s.amount, category: CATEGORY_LABEL[s.category] })),
      upcomingEventTip: upcomingWithTip && eventTip
        ? { title: upcomingWithTip.title, tip: eventTip.label, amount: eventTip.amount }
        : null,
    },
    links,
    followUps: ["이번 달 예산 괜찮아?", "내 소비 패턴 어때?"],
  };
}

/** 3) 다가오는 일정·큰 지출 질문 ("다가오는 일정 뭐야?", "이번 달 큰 지출 알려줘") */
function tryAnswerUpcoming(question: string, ctx: AssistantContext): ComputedAnswer | null {
  if (!/다가오는|예정|앞으로|큰\s*지출|무슨\s*일정|일정\s*(뭐|알려|있)|다음\s*일정/.test(question)) return null;

  const { data, today } = ctx;
  const upcoming = data.events
    .filter((e) => e.startDate >= today)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));

  if (upcoming.length === 0) {
    return {
      intent: "upcoming",
      reply: "오늘 이후로 등록된 일정이 아직 없어요. 예정된 약속이나 여행을 추가하면 월말 예산에 바로 반영해 드려요.",
      facts: { count: 0, totalPredicted: 0, events: [] },
      links: [{ label: "새 일정 추가하기", href: "/events/new" }],
      followUps: ["이번 달 예산 괜찮아?", "내 소비 패턴 어때?"],
    };
  }

  const withAmount = upcoming.map((e) => ({
    event: e,
    amount: e.prediction ? predictionTotal(e.prediction) : 0,
  }));
  const totalPredicted = withAmount.reduce((sum, x) => sum + x.amount, 0);
  const biggest = [...withAmount].sort((a, b) => b.amount - a.amount)[0];

  const topList = withAmount
    .slice(0, 3)
    .map(
      ({ event, amount }) =>
        `${formatDateKo(event.startDate, false)}(${dDayLabel(event.startDate, today)}) '${event.title}'${amount > 0 ? ` ${formatCompact(amount)}원` : ""}`,
    )
    .join(", ");

  const reply =
    `다가오는 일정은 총 ${upcoming.length}건(예상 합계 ${formatWon(totalPredicted)})이에요. ` +
    `${topList}${upcoming.length > 3 ? ` 외 ${upcoming.length - 3}건` : ""}이 예정되어 있고, ` +
    `가장 큰 지출은 '${biggest.event.title}'(${formatWon(biggest.amount)})이에요.`;

  return {
    intent: "upcoming",
    reply,
    facts: {
      count: upcoming.length,
      totalPredicted,
      biggest: { title: biggest.event.title, date: biggest.event.startDate, amount: biggest.amount },
      upcoming: withAmount.slice(0, 5).map(({ event, amount }) => ({
        title: event.title,
        date: event.startDate,
        dDay: dDayLabel(event.startDate, today),
        predicted: amount,
      })),
    },
    links: [
      ...withAmount.slice(0, 2).map(({ event }) => ({ label: event.title, href: `/events/${event.id}` })),
      { label: "새 일정 추가", href: "/events/new" },
    ],
    followUps: ["어떻게 줄이면 좋을까?", "이번 달 예산 괜찮아?"],
  };
}

/** 4) 이번 달/다음 달 예산 및 이번 주 상태 ("이번 달 예산 괜찮아?", "얼마 남았어?", "이번 주 얼마나 쓸 것 같아?") */
function tryAnswerBudget(question: string, ctx: AssistantContext): ComputedAnswer | null {
  if (!/예산|남았|여유|초과|부족|잔액|이번\s*주|다음\s*달|월말|괜찮|버틸/.test(question)) return null;

  const { data, today, fixedExpenses, monthlyBudgets, savedGoals } = ctx;

  // 이번 주 소비 질문
  if (/이번\s*주/.test(question)) {
    const currentGoal = savedGoals?.[monthKey(today)];
    const week = weekSummary(data, today, fixedExpenses, currentGoal, ctx.dailyBaseline);
    const weekSpent = week.days.filter((d) => d.date <= today).reduce((sum, d) => sum + d.amount, 0);
    const weekUpcoming = Math.max(0, week.total - weekSpent);
    const weather = spendWeather(week.total, week.usual);
    const diff = week.total - week.usual;
    const compareText =
      week.usual > 0
        ? diff > 0
          ? `평소 주간 평균(${formatWon(week.usual)})보다 ${formatCompact(diff)}원 많은 편이에요.`
          : `평소 주간 평균(${formatWon(week.usual)})보다 ${formatCompact(-diff)}원 적은 편이에요.`
        : "";
    const reply = `이번 주는 이미 쓴 ${formatWon(weekSpent)}과 남은 예상 ${formatWon(weekUpcoming)}을 합쳐 총 ${formatWon(week.total)} 쓸 전망이에요 (소비 날씨: ${WEATHER_LABEL[weather]}). ${compareText}`.trim();

    return {
      intent: "budget",
      reply,
      facts: {
        scope: "week",
        spent: weekSpent,
        upcoming: weekUpcoming,
        total: week.total,
        usual: week.usual,
        weather: WEATHER_LABEL[weather],
      },
      links: [
        { label: "캘린더 홈 보기", href: "/" },
        { label: "예산 조정하기", href: "/simulate" },
      ],
      followUps: ["이번 달 예산 괜찮아?", "다가오는 큰 지출 뭐야?"],
    };
  }

  const { month, label } = resolveTargetMonth(question, today);
  const forecast = computeMonthForecast(data, month, today, {
    fixedExpenses,
    monthlyBudgets,
    adjustments: savedGoals?.[month],
    dailyBaseline: ctx.dailyBaseline,
  });
  const predictedTotal = forecast.spent + forecast.routineProjected + forecast.eventsProjected;
  const remaining = forecast.projectedBalance;

  const statusText =
    remaining >= 0
      ? `예산 ${formatWon(forecast.budget)} 안에서 약 ${formatWon(remaining)} 남을 예상이에요.`
      : `예산 ${formatWon(forecast.budget)}보다 약 ${formatWon(-remaining)} 넘칠 예상이에요.`;

  const detail =
    `지금까지 쓴 돈 ${formatWon(forecast.spent)}, 다가오는 일정 ${formatWon(forecast.eventsProjected)}, ` +
    `남은 평소·고정 생활비 ${formatWon(forecast.routineProjected)}을 합쳐 월말 예상 총지출은 ${formatWon(predictedTotal)}이에요.`;

  return {
    intent: "budget",
    reply: `${label}(${formatMonthKo(month)})은 ${statusText} ${detail}`,
    facts: {
      scope: "month",
      month,
      monthLabel: label,
      budget: forecast.budget,
      spent: forecast.spent,
      eventsProjected: forecast.eventsProjected,
      routineProjected: forecast.routineProjected,
      predictedTotal,
      remaining,
      status: forecast.status,
    },
    links: [
      { label: "예산 조정 시뮬레이터", href: `/simulate?month=${month}` },
      { label: "소비 분석 보기", href: "/insights" },
    ],
    followUps:
      remaining < 0
        ? ["어떻게 줄이면 좋을까?", "다가오는 큰 지출 뭐야?"]
        : ["다음 달 예산은 어때?", "어디서 제일 많이 썼어?"],
  };
}

/** 5) 장소·일정 종류 평균 질문 ("성수동에서 보통 얼마 써?", "친구 모임 평균 얼마야?") */
function tryAnswerPlaceOrEventType(question: string, ctx: AssistantContext): ComputedAnswer | null {
  const { data, today } = ctx;
  const pastEvents = data.events
    .filter((e) => e.endDate <= today)
    .map((e) => ({ event: e, actual: eventActualSpend(data, e.id) }))
    .filter((x) => x.actual > 0);

  // 장소 일치
  const locations = [...new Set(pastEvents.map((x) => x.event.location).filter((l): l is string => Boolean(l)))].sort(
    (a, b) => b.length - a.length,
  );
  const matchedLocation = locations.find((loc) => {
    const key = placeKey(loc);
    return key.length >= 2 && (question.includes(loc) || question.includes(key));
  });

  if (matchedLocation) {
    const key = placeKey(matchedLocation);
    const matched = pastEvents
      .filter((x) => x.event.location && (placeKey(x.event.location).includes(key) || key.includes(placeKey(x.event.location))))
      .sort((a, b) => b.event.startDate.localeCompare(a.event.startDate));
    const total = matched.reduce((sum, x) => sum + x.actual, 0);
    const avg = Math.round(total / matched.length);
    const latest = matched[0];

    return {
      intent: "place_or_event",
      reply: `${matchedLocation} 일정은 지난 ${matched.length}번 동안 평균 ${formatWon(avg)} (총 ${formatWon(total)}) 썼어요. 가장 최근에는 ${formatDateKo(latest.event.startDate)} '${latest.event.title}'에서 ${formatWon(latest.actual)}을 썼어요.`,
      facts: {
        location: matchedLocation,
        count: matched.length,
        average: avg,
        total,
        latest: { title: latest.event.title, date: latest.event.startDate, amount: latest.actual },
      },
      links: [
        { label: `${latest.event.title} 보기`, href: `/events/${latest.event.id}` },
        { label: `'${matchedLocation}' 검색`, href: `/search?q=${encodeURIComponent(matchedLocation)}` },
      ],
      followUps: ["이번 달 예산 괜찮아?", "어떻게 줄이면 좋을까?"],
    };
  }

  // 일정 종류 평균 ("친구 모임 평균 얼마야?", "여행 보통 얼마 써?")
  const asksEventAverage = /평균|보통|얼마\s*(써|쓰|들|썼)|일정|모임|여행|데이트|회식|공연/.test(question);
  const matchedType = asksEventAverage ? EVENT_TYPE_KEYWORDS.find(([, re]) => re.test(question))?.[0] : undefined;
  if (matchedType) {
    const matched = pastEvents
      .filter((x) => x.event.eventType === matchedType)
      .sort((a, b) => b.event.startDate.localeCompare(a.event.startDate));
    const typeLabel = EVENT_TYPE_LABEL[matchedType];
    if (matched.length === 0) {
      return {
        intent: "place_or_event",
        reply: `실제 지출이 기록된 지난 ${typeLabel} 일정이 아직 없어요.`,
        facts: { eventType: typeLabel, count: 0 },
        links: [{ label: "새 일정 추가하기", href: "/events/new" }],
        followUps: ["이번 달 예산 괜찮아?", "다가오는 일정 뭐야?"],
      };
    }
    const total = matched.reduce((sum, x) => sum + x.actual, 0);
    const avg = Math.round(total / matched.length);
    const latest = matched[0];

    return {
      intent: "place_or_event",
      reply: `지난 ${typeLabel} 일정은 총 ${matched.length}건으로, 1회 평균 ${formatWon(avg)} (합계 ${formatWon(total)}) 썼어요. 최근 기록은 ${formatDateKo(latest.event.startDate)} '${latest.event.title}'(${formatWon(latest.actual)})이에요.`,
      facts: {
        eventType: typeLabel,
        count: matched.length,
        average: avg,
        total,
        latest: { title: latest.event.title, date: latest.event.startDate, amount: latest.actual },
      },
      links: [
        { label: `${latest.event.title} 보기`, href: `/events/${latest.event.id}` },
        { label: "일정별 평균 보기", href: "/insights" },
      ],
      followUps: ["이번 달 예산 괜찮아?", "다가오는 큰 지출 뭐야?"],
    };
  }

  return null;
}

/** 6) 카테고리·사용처 지출 조회 ("배달에 얼마나 썼어?", "스타벅스 얼마 썼어?", "어디서 제일 많이 썼어?") */
function tryAnswerSpending(question: string, ctx: AssistantContext): ComputedAnswer | null {
  const { data, today } = ctx;
  const currentMonth = monthKey(today);

  // 기간 결정
  let start: ISODate;
  let end: ISODate;
  let periodLabel: string;
  if (/전체|지금까지\s*다|누적/.test(question)) {
    start = "0000-01-01";
    end = "9999-12-31";
    periodLabel = "전체 기간";
  } else if (/3\s*개월|90\s*일/.test(question)) {
    const insights90 = buildInsights(data, today, 90);
    start = insights90.start;
    end = today;
    periodLabel = "최근 3개월";
  } else if (/지난\s*달|저번\s*달|전월/.test(question)) {
    const prev = addMonths(currentMonth, -1);
    start = monthStart(prev);
    end = monthEnd(prev);
    periodLabel = `${Number(prev.slice(5))}월(지난 달)`;
  } else {
    const explicit = question.match(/(\d{1,2})\s*월/);
    if (explicit) {
      const m = Number(explicit[1]);
      if (m >= 1 && m <= 12) {
        const target = `${today.slice(0, 4)}-${String(m).padStart(2, "0")}`;
        start = monthStart(target);
        end = monthEnd(target);
        periodLabel = `${m}월`;
      } else {
        start = monthStart(currentMonth);
        end = today;
        periodLabel = "이번 달";
      }
    } else {
      start = monthStart(currentMonth);
      end = today;
      periodLabel = "이번 달";
    }
  }

  const inPeriod = data.transactions.filter((t) => t.date >= start && t.date <= end);
  const periodTotal = inPeriod.reduce((sum, t) => sum + t.amount, 0);

  // 사용처(가맹점) 직접 매칭
  const normalizedQ = normalize(question);
  const merchants = [...new Set(data.transactions.map((t) => t.merchant.trim()).filter((m) => m.length >= 2))].sort(
    (a, b) => b.length - a.length,
  );
  const matchedMerchant = merchants.find((m) => normalizedQ.includes(normalize(m)));
  if (matchedMerchant) {
    const matched = inPeriod.filter((t) => normalize(t.merchant) === normalize(matchedMerchant));
    const allMatched = data.transactions.filter((t) => normalize(t.merchant) === normalize(matchedMerchant));
    const targetList = matched.length > 0 ? matched : allMatched;
    const scopeLabel = matched.length > 0 ? periodLabel : "전체 기간";
    const sum = targetList.reduce((acc, t) => acc + t.amount, 0);
    const avg = Math.round(sum / targetList.length);
    const latest = [...targetList].sort((a, b) => b.date.localeCompare(a.date))[0];

    return {
      intent: "spending",
      reply: `${scopeLabel} '${matchedMerchant}'에서 총 ${targetList.length}번, ${formatWon(sum)}을 썼어요 (1회 평균 ${formatCompact(avg)}원, 최근 ${formatDateKo(latest.date)}).`,
      facts: {
        merchant: matchedMerchant,
        scope: scopeLabel,
        count: targetList.length,
        total: sum,
        average: avg,
        latestDate: latest.date,
      },
      links: [{ label: `'${matchedMerchant}' 내역 보기`, href: `/search?q=${encodeURIComponent(matchedMerchant)}` }],
      followUps: ["어디서 제일 많이 썼어?", "어떻게 줄이면 좋을까?"],
    };
  }

  // 카테고리 매칭
  const matchedCategory = CATEGORY_KEYWORDS.find(([, re]) => re.test(question))?.[0];
  if (matchedCategory) {
    const matched = inPeriod.filter((t) => t.category === matchedCategory);
    const sum = matched.reduce((acc, t) => acc + t.amount, 0);
    const catLabel = CATEGORY_LABEL[matchedCategory];
    if (matched.length === 0) {
      return {
        intent: "spending",
        reply: `${periodLabel}에는 ${catLabel} 지출이 아직 없어요.`,
        facts: { category: catLabel, scope: periodLabel, count: 0, total: 0 },
        links: [{ label: "소비 분석 보기", href: "/insights" }],
        followUps: ["어디서 제일 많이 썼어?", "이번 달 예산 괜찮아?"],
      };
    }
    const share = periodTotal > 0 ? Math.round((sum / periodTotal) * 100) : 0;
    const avg = Math.round(sum / matched.length);
    return {
      intent: "spending",
      reply: `${periodLabel} ${catLabel}에 총 ${matched.length}번, ${formatWon(sum)}을 썼어요 (${periodLabel} 전체 지출의 ${share}%, 1회 평균 ${formatCompact(avg)}원).`,
      facts: {
        category: catLabel,
        scope: periodLabel,
        count: matched.length,
        total: sum,
        sharePercent: share,
        average: avg,
      },
      links: [
        { label: `'${catLabel}' 내역 검색`, href: `/search?q=${encodeURIComponent(catLabel)}` },
        { label: "예산 조정하기", href: "/simulate" },
      ],
      followUps: ["어떻게 줄이면 좋을까?", "이번 달 예산 괜찮아?"],
    };
  }

  // "어디서 제일 많이 썼어?" / "가장 많이 쓴 카테고리"
  if (/어디서\s*(제일|가장)\s*많이|제일\s*많이\s*쓴|가장\s*많이\s*쓴|최다|지출\s*순위|많이\s*썼/.test(question)) {
    const byCat = new Map<Category, number>();
    const byMerchant = new Map<string, { amount: number; count: number }>();
    for (const t of inPeriod) {
      byCat.set(t.category, (byCat.get(t.category) ?? 0) + t.amount);
      const prev = byMerchant.get(t.merchant) ?? { amount: 0, count: 0 };
      byMerchant.set(t.merchant, { amount: prev.amount + t.amount, count: prev.count + 1 });
    }
    const topCats = [...byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    const topMerchant = [...byMerchant.entries()].sort((a, b) => b[1].amount - a[1].amount)[0];

    if (topCats.length === 0) {
      return {
        intent: "spending",
        reply: `${periodLabel}에는 기록된 지출이 아직 없어요.`,
        facts: { scope: periodLabel, total: 0 },
        links: [{ label: "소비 분석 보기", href: "/insights" }],
        followUps: ["다가오는 일정 뭐야?", "이번 달 예산 괜찮아?"],
      };
    }

    const catText = topCats
      .map(([c, amt]) => `${CATEGORY_LABEL[c]} ${formatCompact(amt)}원(${Math.round((amt / periodTotal) * 100)}%)`)
      .join(", ");
    const merchantText = topMerchant
      ? ` 사용처 기준으로는 '${topMerchant[0]}'(${topMerchant[1].count}번, ${formatWon(topMerchant[1].amount)})이 가장 컸어요.`
      : "";

    return {
      intent: "spending",
      reply: `${periodLabel} 총지출 ${formatWon(periodTotal)} 중 ${catText} 순으로 많이 썼어요.${merchantText}`,
      facts: {
        scope: periodLabel,
        total: periodTotal,
        topCategories: topCats.map(([c, amt]) => ({
          category: CATEGORY_LABEL[c],
          amount: amt,
          sharePercent: Math.round((amt / periodTotal) * 100),
        })),
        topMerchant: topMerchant ? { name: topMerchant[0], ...topMerchant[1] } : null,
      },
      links: [{ label: "소비 분석 자세히 보기", href: "/insights" }],
      followUps: ["어떻게 줄이면 좋을까?", "내 소비 패턴 어때?"],
    };
  }

  return null;
}

/** 7) 소비 패턴·예측 정확도·전월 비교 질문 */
function tryAnswerInsights(question: string, ctx: AssistantContext): ComputedAnswer | null {
  if (!/패턴|분석|정확도|잘\s*맞|예측.*비교|주말|평일|전월|지난\s*달.*비교|요약/.test(question)) return null;

  const { data, today } = ctx;
  const report = buildInsights(data, today, 30);
  const comparison = buildMonthComparison(data, today);
  const accuracy = buildPredictionAccuracy(data, today);

  if (/정확도|잘\s*맞|예측.*비교/.test(question)) {
    if (accuracy.count === 0 || accuracy.averageAccuracy === null) {
      return {
        intent: "insights",
        reply: "예상 금액과 실제 지출이 모두 기록된 지난 일정이 아직 없어서 정확도를 계산할 수 없어요.",
        facts: { accuracyCount: 0 },
        links: [{ label: "소비 분석 보기", href: "/insights" }],
        followUps: ["내 소비 패턴 어때?", "이번 달 예산 괜찮아?"],
      };
    }
    const biasRatio =
      accuracy.totalPredicted > 0 ? (accuracy.totalActual - accuracy.totalPredicted) / accuracy.totalPredicted : 0;
    const bias =
      biasRatio >= 0.03
        ? `실제로 평균 ${Math.round(biasRatio * 100)}% 더 쓰는 편이에요.`
        : biasRatio <= -0.03
          ? `실제로 평균 ${Math.round(Math.abs(biasRatio) * 100)}% 덜 쓰는 편이에요.`
          : "예상과 거의 비슷하게 쓰고 있어요.";
    return {
      intent: "insights",
      reply: `예측과 실제가 모두 기록된 일정 ${accuracy.count}건의 평균 정확도는 ${accuracy.averageAccuracy}%예요. 예상 합계 ${formatWon(accuracy.totalPredicted)}, 실제 합계 ${formatWon(accuracy.totalActual)}으로 ${bias} 이 경향은 다음 일정 예측 보정에도 반영돼요.`,
      facts: {
        count: accuracy.count,
        averageAccuracy: accuracy.averageAccuracy,
        totalPredicted: accuracy.totalPredicted,
        totalActual: accuracy.totalActual,
        biasRatio,
      },
      links: [{ label: "예측 정확도 리포트 보기", href: "/insights" }],
      followUps: ["이번 달 예산 괜찮아?", "어떻게 줄이면 좋을까?"],
    };
  }

  const narrative = buildNarrativeSummary(report, comparison, accuracy);
  const comparisonDiff = comparison.currentTotal - comparison.previousSameDayTotal;
  return {
    intent: "insights",
    reply: narrative || `최근 30일 총지출은 ${formatWon(report.total)}이에요.`,
    facts: {
      days: report.days,
      total: report.total,
      previousTotal: report.previousTotal,
      topCategory: report.byCategory[0]
        ? {
            category: CATEGORY_LABEL[report.byCategory[0].category],
            amount: report.byCategory[0].amount,
            sharePercent: Math.round(report.byCategory[0].share * 100),
          }
        : null,
      monthComparison: {
        currentTotal: comparison.currentTotal,
        previousSameDayTotal: comparison.previousSameDayTotal,
        diff: comparisonDiff,
      },
      averageAccuracy: accuracy.averageAccuracy,
    },
    links: [{ label: "소비 분석 화면 열기", href: "/insights" }],
    followUps: ["예측 잘 맞아?", "어떻게 줄이면 좋을까?"],
  };
}

/** 8) 기본 종합 요약 */
function buildOverviewAnswer(ctx: AssistantContext): ComputedAnswer {
  const { data, today, fixedExpenses, monthlyBudgets, savedGoals, dailyBaseline } = ctx;
  const month = monthKey(today);
  const forecast = computeMonthForecast(data, month, today, {
    fixedExpenses,
    monthlyBudgets,
    adjustments: savedGoals?.[month],
    dailyBaseline,
  });
  const predictedTotal = forecast.spent + forecast.routineProjected + forecast.eventsProjected;
  const remaining = forecast.projectedBalance;
  const upcomingCount = data.events.filter((e: CalendarEvent) => e.startDate >= today).length;
  const statusLine =
    remaining >= 0
      ? `예산 안에서 약 ${formatWon(remaining)} 남을 예상이에요`
      : `예산보다 약 ${formatWon(-remaining)} 넘칠 예상이에요`;

  const starters = buildStarterQuestions(data, today);

  return {
    intent: "overview",
    reply: `이번 달은 지금까지 ${formatWon(forecast.spent)} 썼고, 다가오는 일정 ${upcomingCount}건을 포함해 ${statusLine}. 사람 이름('민지 언제 만났지?'), 카테고리 지출('배달에 얼마나 썼어?'), 절약 방법도 물어보실 수 있어요.`,
    facts: {
      month,
      spent: forecast.spent,
      predictedTotal,
      remaining,
      upcomingCount,
    },
    links: [
      { label: "예산 조정하기", href: "/simulate" },
      { label: "통합 검색", href: "/search" },
    ],
    followUps: starters.slice(0, 3),
  };
}

/**
 * 채팅 문장이 일정 등록 요청인지 감지하고, 일정 본문만 깔끔하게 추출한다.
 * 예: "다음 주 토요일 민지랑 성수동 저녁 일정 추가해 줘" → "다음 주 토요일 민지랑 성수동 저녁"
 */
export function extractCreateEventText(rawQuestion: string): string | null {
  const q = rawQuestion.trim();
  const cmdPattern =
    /(?:일정(?:을|으로)?\s*)?(?:추가|등록|잡아|넣어|기록|만들어)\s*(?:해\s*)?(?:줘|주세요|줄래|볼까|놔|놓아)?[.!?~]*$/;
  if (!cmdPattern.test(q)) return null;
  // 단순 질문("어떻게 추가해?")은 제외
  if (/어떻게|방법|어디서/.test(q)) return null;

  const cleaned = q
    .replace(cmdPattern, "")
    .replace(/(?:캘린더에|달력에|일정으로|일정을|일정)\s*$/, "")
    .trim();
  return cleaned.length >= 2 ? cleaned : null;
}

/** 예측된 일정이 해당 달 예산에 미치는 영향을 코드로 계산하고 채팅 응답을 만든다 */
export function buildCreateEventAnswer(
  prediction: NonNullable<CalendarEvent["prediction"]>,
  source: "ai" | "mock",
  ctx: AssistantContext,
): ComputedAnswer & {
  suggestedEvent: {
    prediction: NonNullable<CalendarEvent["prediction"]>;
    source: "ai" | "mock";
    month: MonthKey;
    estimatedTotal: number;
    projectedBalanceBefore: number;
    projectedBalanceAfter: number;
  };
} {
  const { data, today, fixedExpenses, monthlyBudgets, savedGoals, dailyBaseline } = ctx;
  const month = monthKey(prediction.startDate);
  const estimatedTotal = predictionTotal(prediction);
  const opts = { fixedExpenses, monthlyBudgets, adjustments: savedGoals?.[month], dailyBaseline };
  const before = computeMonthForecast(data, month, today, opts);

  const syntheticEvent: CalendarEvent = {
    id: "__chat_preview__",
    title: prediction.title,
    startDate: prediction.startDate,
    endDate: prediction.endDate,
    eventType: prediction.eventType,
    location: prediction.location,
    people: prediction.people,
    prediction,
    source,
  };
  const after = computeMonthForecast(
    { ...data, events: [...data.events, syntheticEvent] },
    month,
    today,
    opts,
  );

  const balanceText =
    after.projectedBalance >= 0
      ? `추가해도 ${Number(month.slice(5))}월 예산이 ${formatWon(after.projectedBalance)} 남아요.`
      : `추가하면 ${Number(month.slice(5))}월 예산보다 ${formatWon(-after.projectedBalance)} 넘칠 예상이에요.`;

  const reply =
    `${formatDateKo(prediction.startDate)} '${prediction.title}' 일정의 예상 지출은 ${formatWon(estimatedTotal)}이에요. ` +
    `${balanceText} 아래 카드에서 바로 캘린더에 저장할 수 있어요.`;

  return {
    intent: "create_event",
    reply,
    facts: {
      title: prediction.title,
      startDate: prediction.startDate,
      endDate: prediction.endDate,
      estimatedTotal,
      month,
      projectedBalanceBefore: before.projectedBalance,
      projectedBalanceAfter: after.projectedBalance,
    },
    links: [{ label: "상세 편집으로 열기", href: `/events/new?date=${prediction.startDate}` }],
    followUps:
      after.projectedBalance < 0
        ? ["어떻게 줄이면 좋을까?", "이번 달 예산 괜찮아?"]
        : ["이번 달 예산 괜찮아?", "다가오는 큰 지출 뭐야?"],
    suggestedEvent: {
      prediction,
      source,
      month,
      estimatedTotal,
      projectedBalanceBefore: before.projectedBalance,
      projectedBalanceAfter: after.projectedBalance,
    },
  };
}

/** 사용자 질문에 대해 코드로 정확히 계산된 답변과 사실을 돌려준다 */
export function answerQuestion(rawQuestion: string, ctx: AssistantContext): ComputedAnswer {
  const question = rawQuestion.trim();
  if (!question) return buildOverviewAnswer(ctx);

  return (
    tryAnswerPeople(question, ctx) ??
    tryAnswerSaving(question, ctx) ??
    tryAnswerUpcoming(question, ctx) ??
    tryAnswerPlaceOrEventType(question, ctx) ??
    tryAnswerSpending(question, ctx) ??
    tryAnswerBudget(question, ctx) ??
    tryAnswerInsights(question, ctx) ??
    buildOverviewAnswer(ctx)
  );
}
