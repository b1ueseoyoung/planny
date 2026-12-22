// 이번 달 상자의 쌓기 계산: 물건이 상자 안에 자리 잡고, 튀고, 눌렀을 때 맞는 물건을 찾는지
import assert from "node:assert/strict";
import test from "node:test";
import { computeMonthForecast } from "@planny/core/forecast";
import { createMockData } from "@planny/core/mock-data";
import { BOX_OBJECTS, buildMonthBox, planEventDrop } from "@planny/core/month-box";
import { areaPerWon, itemAt, itemSize, makeRoom, pileTop, simplify, stackItems, stackNow } from "../src/box/pile.ts";
import { OBJECT_SHAPES } from "../src/box/object-shapes.ts";

const SIZE = { width: 393, height: 460 };
const DAYS = ["2026-12-03", "2026-12-12", "2026-12-23", "2026-12-30"];

function boxFor(day, budget = 1_200_000, size = SIZE) {
  const data = { ...createMockData(day), budget };
  const forecast = computeMonthForecast(data, day.slice(0, 7), day);
  const box = buildMonthBox(data, forecast, day);
  const weights = box.items.reduce((sum, i) => sum + i.weight, 0);
  return { box, input: { size, areaPerWon: areaPerWon(size, box.capacity, weights), falling: box.items, over: box.balance < 0 } };
}

/** 물건 겉모양의 꼭짓점이 놓인 자리 */
function corners(item) {
  const shape = OBJECT_SHAPES[item.object];
  const scale = item.width / shape.width;
  const [cos, sin] = [Math.cos(item.angle), Math.sin(item.angle)];
  return shape.hull.map(([x, y]) => [
    item.x + (cos * x - sin * y) * scale,
    item.y + (sin * x + cos * y) * scale,
  ]);
}

test("어느 날이든 모든 물건이 벽과 바닥 안에 멈춘다", () => {
  for (const day of DAYS) {
    for (const budget of [1_200_000, 700_000]) {
      for (const size of [SIZE, { width: 320, height: 300 }, { width: 430, height: 560 }]) {
        const { box, input } = boxFor(day, budget, size);
        const { items, duration } = stackNow(input);
        assert.equal(items.length, box.items.length);
        assert.ok(duration > 1 && duration < 6, `${day} ${duration.toFixed(1)}초`);
        for (const item of items) {
          for (const [x, y] of corners(item)) {
            const place = `${day} ${budget} ${size.width} ${item.id} (${x.toFixed(0)}, ${y.toFixed(0)})`;
            assert.ok(x > -12 && x < size.width + 12, `벽 밖: ${place}`);
            assert.ok(y < size.height + 12, `바닥 아래: ${place}`);
          }
        }
      }
    }
  }
});

test("예산 안이면 물건이 예산 선 아래에 다 들어가고, 넘기면 조금이라도 선을 넘는다", () => {
  for (const size of [SIZE, { width: 320, height: 300 }, { width: 411, height: 610 }]) {
    for (const day of DAYS) {
      const under = pileTop(stackNow(boxFor(day, 1_200_000, size).input).items);
      assert.ok(under > 0, `${day} ${size.height} 예산 안인데 ${under.toFixed(0)}`);
      assert.ok(under < size.height * 0.24, `${day} ${size.height} 위가 너무 빔 ${under.toFixed(0)}`);
      const data = boxFor(day, 1_200_000, size).box;
      const over = boxFor(day, 1_200_000 - data.balance - 20_000, size);
      assert.equal(over.box.balance, -20_000);
      const top = pileTop(stackNow(over.input).items);
      assert.ok(top < 0 && top > -70, `${day} ${size.height} 넘겼는데 ${top.toFixed(0)}`);
    }
  }
});

test("일정 물건은 넘어지지 않고 서 있다", () => {
  for (const day of DAYS) {
    for (const budget of [1_200_000, 850_000, 800_000]) {
      for (const item of stackNow(boxFor(day, budget, { width: 411, height: 610 }).input).items) {
        if (item.kind === "event") assert.ok(Math.abs(item.angle) < 0.6, `${day} ${budget} ${item.angle.toFixed(2)}`);
      }
    }
  }
});

test("그림 넓이는 금액에 비례한다", () => {
  const small = itemSize("coffee", 10_000, 0.1);
  const large = itemSize("coffee", 40_000, 0.1);
  assert.ok(Math.abs(large.width / small.width - 2) < 1e-9);
  for (const object of BOX_OBJECTS) {
    const { width, height } = itemSize(object, 50_000, 0.1);
    const shape = OBJECT_SHAPES[object];
    assert.ok(Math.abs((width * height * shape.area) / (shape.width * shape.height) - 5_000) < 1);
  }
});

test("쓴 돈 물건은 처음 닿았을 때 통통 튀고, 부딪히면 눌린다", () => {
  const { items } = stackNow(boxFor("2026-12-23").input);
  const spent = items.filter((i) => i.kind === "spent");
  const rises = spent.map(({ frames }) => {
    let lowest = -Infinity;
    let rise = 0;
    for (const f of frames) {
      if (f.y > lowest) lowest = f.y;
      rise = Math.max(rise, lowest - f.y);
    }
    return rise;
  });
  const average = rises.reduce((a, b) => a + b, 0) / rises.length;
  assert.ok(average > 20, `튀어 오른 높이 평균 ${average.toFixed(0)}`);
  assert.ok(Math.max(...spent.flatMap((i) => i.frames.map((f) => f.squash))) > 0.1);
  assert.ok(spent.every((i) => i.frames.at(-1).squash === 0), "멈춘 뒤에는 원래 모양이다");
});

test("쓴 돈이 먼저, 남는 돈이 마지막에 떨어지고, 같은 상자는 늘 같은 모양이다", () => {
  const { input } = boxFor("2026-12-23");
  const pile = stackNow(input);
  const start = (kind) => pile.items.filter((i) => i.kind === kind).map((i) => i.frames[0].t);
  assert.ok(Math.max(...start("spent")) < Math.min(...start("routine")));
  assert.ok(Math.max(...start("routine")) < Math.min(...start("left")));
  assert.deepEqual(stackNow(input), pile);
});

test("나눠 계산해도 결과가 같고, 장면을 줄여도 원래 움직임에서 벗어나지 않는다", () => {
  const { input } = boxFor("2026-12-12");
  const steps = stackItems(input);
  let count = 0;
  let step = steps.next();
  while (!step.done) {
    count++;
    step = steps.next();
  }
  assert.ok(count > 100);
  assert.deepEqual(step.value, stackNow(input));

  const frames = Array.from({ length: 60 }, (_, i) => ({ t: i / 30, x: 5, y: 40 * Math.abs(Math.sin(i / 9)), angle: i / 60, squash: 0 }));
  const kept = simplify(frames);
  assert.ok(kept.length < frames.length / 2);
  for (const f of frames) {
    const after = kept.findIndex((k) => k.t >= f.t);
    const [a, b] = [kept[Math.max(0, after - 1)], kept[after]];
    const y = a.t === b.t ? b.y : a.y + ((b.y - a.y) * (f.t - a.t)) / (b.t - a.t);
    assert.ok(Math.abs(y - f.y) < 0.7);
  }
});

test("누른 자리의 물건을 찾고, 빈 곳을 누르면 아무것도 고르지 않는다", () => {
  const { items } = stackNow(boxFor("2026-12-23").input);
  let found = 0;
  for (const item of items) if (itemAt(items, item.x, item.y)?.id === item.id) found++;
  assert.ok(found / items.length > 0.9, `${found}/${items.length}`);
  assert.equal(itemAt(items, 5, 5), null);
});

test("이미 쌓인 물건 위에 새 물건만 떨어뜨릴 수 있다", () => {
  const { box, input } = boxFor("2026-12-23");
  const resting = stackNow(input).items.filter((i) => i.kind !== "left");
  const added = { ...box.items.find((i) => i.kind === "event"), id: "event_new", weight: 42_000 };
  const { items } = stackNow({ ...input, falling: [added], resting });
  assert.equal(items.length, resting.length + 1);
  const moved = resting.map((r) => Math.hypot(...["x", "y"].map((k) => items.find((i) => i.id === r.id)[k] - r[k])));
  assert.ok(moved.sort((a, b) => a - b)[Math.floor(moved.length / 2)] < 12, "아래 물건은 거의 그대로다");
  assert.ok(items.at(-1).y < SIZE.height * 0.6, "새 물건은 위쪽에 얹힌다");
});

test("새 일정은 쌓인 상자에 하나만 떨어지고, 돈이 남으면 예산 선을 넘지 않는다", () => {
  const size = { width: 411, height: 280 };
  for (const [day, budget, amount] of [
    ["2026-12-03", 1_200_000, 150_000],
    ["2026-12-10", 1_600_000, 400_000],
    ["2026-12-17", 1_200_000, 30_000],
    ["2026-12-23", 1_200_000, 61_000],
    ["2026-12-23", 5_000_000, 400_000],
  ]) {
    const { box: before, input } = boxFor(day, budget, size);
    const data = { ...createMockData(day), budget };
    const extraEvent = {
      title: "회사 회식",
      startDate: "2026-12-30",
      endDate: "2026-12-30",
      eventType: "work",
      location: null,
      people: [],
      items: [{ category: "meal", label: "회식비", amount }],
      reasons: [],
      savingTips: [],
    };
    const forecast = computeMonthForecast(data, "2026-12", day, { extraEvent });
    const plan = planEventDrop(before, buildMonthBox(data, forecast, day, { extraEvent }));
    const base = stackNow(input);
    const [event] = plan.falling;
    const span = itemSize(event.object, event.weight, base.areaPerWon).width;
    const { resting, leaving } = makeRoom(base.items, plan.keepLeft, span, size.width);
    const pile = stackNow({ size, areaPerWon: base.areaPerWon, falling: plan.falling, resting });
    const place = `${day} ${budget} ${amount}`;
    assert.ok(leaving.every((i) => i.kind === "left"), place);
    assert.equal(resting.filter((i) => i.kind === "left").length, plan.keepLeft, place);
    assert.equal(pile.items.length, resting.length + plan.falling.length, place);
    assert.ok(pileTop(pile.items) > -12, `${place} 맨 위 ${pileTop(pile.items).toFixed(0)}`);
    assert.ok(pile.duration < 4, `${place} ${pile.duration.toFixed(1)}초`);
  }
});
