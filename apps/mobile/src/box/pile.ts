// 물건이 상자에 떨어져 쌓이는 움직임을 미리 계산한다. 화면과 상관없는 순수 계산이라 시험에서 그대로 돌린다.
// 계산은 matter-js가 하고, 여기서는 떨어뜨리는 순서, 통통 튀는 높이, 클레이처럼 눌리는 정도를 정한다.
import type { BoxItem, BoxItemKind, BoxObject } from "@planny/core/month-box";
import Matter from "matter-js";
import { OBJECT_SHAPES } from "./object-shapes";

const { Bodies, Body, Composite, Engine, Vertices } = Matter;

type Point = [number, number];

export interface PileSize {
  width: number;
  height: number;
}

/** 다 쌓인 뒤 물건 하나의 자리 (x, y는 그림 가운데) */
export interface PlacedItem {
  id: string;
  object: BoxObject;
  kind: BoxItemKind;
  width: number;
  height: number;
  x: number;
  y: number;
  angle: number;
}

/** 움직임의 한 장면. squash가 양수면 납작하게, 음수면 길쭉하게 눌린 상태다 */
export interface PileFrame {
  /** 시작부터 지난 시간(초) */
  t: number;
  x: number;
  y: number;
  angle: number;
  squash: number;
}

export interface PiledItem extends PlacedItem {
  /** 떨어지기 시작해서 멈출 때까지. 줄인 장면만 남긴다 */
  frames: PileFrame[];
}

export interface Pile {
  items: PiledItem[];
  /** 전체 길이(초) */
  duration: number;
  /** 실제로 쌓을 때 쓴 크기 기준 (금액 1원이 차지하는 넓이) */
  areaPerWon: number;
}

export interface PileInput {
  size: PileSize;
  /** 금액 1원이 차지하는 넓이 */
  areaPerWon: number;
  falling: BoxItem[];
  /** 이미 쌓여 있는 물건 (일정 추가 화면에서 새 물건만 떨어뜨릴 때) */
  resting?: PlacedItem[];
  /** 예산을 넘긴 상자. 쌓인 물건이 예산 선을 꼭 넘게 한다 */
  over?: boolean;
}

/** 물건이 빈틈없이 차지는 않으므로, 상자 넓이의 이만큼이 예산이 된다 */
const PACKING = 0.66;
const STEP_MS = 1000 / 60;
/** 이보다 오래 걸리면 덜 멈췄어도 끝낸다 */
const MAX_STEPS = 330;
const GRAVITY = 1.7;
/** 한 걸음(1/60초)마다 떨어지는 속도가 늘어나는 양 */
const FALL = GRAVITY * 0.001 * STEP_MS * STEP_MS;
/** 재생 속도. 계산보다 조금 빠르게 보여 줘야 가볍게 느껴지고, 물건이 많은 달은 더 빠르게 해서 길어지지 않게 한다 */
const PLAYBACK = { min: 1.15, max: 1.4, seconds: 3.9 };

/** 예산이 상자에 꼭 맞게 차는 크기. 예산을 많이 넘겨도 화면을 다 덮지 않게 넘친 만큼은 줄인다 */
export function areaPerWon(size: PileSize, capacity: number, weights: number): number {
  const box = size.width * size.height * PACKING;
  return box / Math.max(capacity, weights / 1.2, 1);
}

/** 쌓인 물건 가운데 가장 높은 곳 (0이 예산 선, 위로 갈수록 음수) */
export function pileTop(items: PlacedItem[]): number {
  return Math.min(...items.flatMap((item) => outline(item).map(([, y]) => y)));
}

/** 놓인 물건 겉모양의 꼭짓점 */
function outline({ object, width, x, y, angle }: PlacedItem): Point[] {
  const { hull, width: base } = OBJECT_SHAPES[object];
  const scale = width / base;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return hull.map(([px, py]) => [x + (cos * px - sin * py) * scale, y + (sin * px + cos * py) * scale]);
}

export function itemSize(object: BoxObject, weight: number, perWon: number): PileSize {
  const shape = OBJECT_SHAPES[object];
  const scale = Math.sqrt((weight * perWon) / shape.area);
  return { width: shape.width * scale, height: shape.height * scale };
}

/** 같은 상자는 늘 같은 모양으로 쌓이게 하는 난수 (mulberry32) */
function createRandom(seedText: string): () => number {
  let seed = 7;
  for (const ch of seedText) seed = (Math.imul(seed, 31) + ch.charCodeAt(0)) | 0;
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 계산에 쓰는 겉모양의 꼭짓점 수. 적을수록 빠르고, 9개면 눈으로는 차이가 없다 */
const BODY_POINTS = 9;
const bodyHulls = new Map<BoxObject, { x: number; y: number }[]>();

/** 겉모양에서 빼도 넓이가 가장 덜 줄어드는 점부터 뺀다 */
function bodyHull(object: BoxObject): { x: number; y: number }[] {
  const saved = bodyHulls.get(object);
  if (saved) return saved;
  const points = OBJECT_SHAPES[object].hull.map(([x, y]) => ({ x, y }));
  const loss = (i: number) => {
    const a = points[(i + points.length - 1) % points.length];
    const b = points[i];
    const c = points[(i + 1) % points.length];
    return Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  };
  while (points.length > BODY_POINTS) {
    let smallest = 0;
    for (let i = 1; i < points.length; i++) if (loss(i) < loss(smallest)) smallest = i;
    points.splice(smallest, 1);
  }
  bodyHulls.set(object, points);
  return points;
}

interface Simulated {
  item: PlacedItem;
  body: Matter.Body;
  /** 몸의 무게중심이 그림 가운데에서 떨어진 거리 */
  offset: { x: number; y: number };
  frames: PileFrame[];
  /** 처음 부딪혔을 때 튀어 오를 높이 */
  hop: number;
  drift: number;
  bounces: number;
  squash: number;
  squashSpeed: number;
  before: { x: number; y: number };
}

function createBody(item: PlacedItem, scale: number): { body: Matter.Body; offset: { x: number; y: number } } {
  const hull = bodyHull(item.object).map(({ x, y }) => ({ x: x * scale, y: y * scale }));
  const offset = Vertices.centre(hull as Matter.Vector[]);
  const body = Bodies.fromVertices(0, 0, [hull as Matter.Vector[]], {
    friction: 0.4,
    frictionStatic: 0.7,
    restitution: 0,
    density: 0.001,
  });
  Body.setAngle(body, item.angle);
  Body.setPosition(body, toBodyPosition(item, offset));
  return { body, offset };
}

function toBodyPosition(item: { x: number; y: number; angle: number }, offset: { x: number; y: number }) {
  const cos = Math.cos(item.angle);
  const sin = Math.sin(item.angle);
  return { x: item.x + cos * offset.x - sin * offset.y, y: item.y + sin * offset.x + cos * offset.y };
}

function toImagePosition(body: Matter.Body, offset: { x: number; y: number }) {
  const cos = Math.cos(body.angle);
  const sin = Math.sin(body.angle);
  return {
    x: body.position.x - cos * offset.x + sin * offset.y,
    y: body.position.y - sin * offset.x - cos * offset.y,
  };
}

/** 예산을 넘긴 상자에서 물건이 선 위로 올라올 높이 */
const OVER_TOP = 12;
/** 예산 안인 상자에서 맨 위 물건과 예산 선 사이. 설명 한 줄이 들어갈 만큼 비운다 */
const UNDER_TOP = 36;
/** 예산 안인 상자에서 물건이 이보다 위로 올라오면 넘친 것처럼 보인다 */
const SAFE_TOP = 6;

/**
 * 쌓기를 조금씩 진행한다. 한 번에 돌리면 휴대폰 화면이 멈추므로, 부르는 쪽이 next()를 나눠 부른다.
 */
export function* stackItems(input: PileInput): Generator<void, Pile> {
  let pile = yield* stackOnce(input);
  let { areaPerWon: perWon } = input;
  const { height } = input.size;
  // 물건 사이 틈은 달마다 다르다. 예산만큼 채웠는데 위가 많이 비면 돈이 더 남은 것처럼 보여서 키워서 다시 쌓는다
  if (!input.over && !input.resting && pileTop(pile.items) > UNDER_TOP + height * 0.06) {
    let grow = Math.min(1.35, (height - UNDER_TOP) / (height - pileTop(pile.items)));
    for (let i = 0; i < 2; i++) {
      const next = yield* stackOnce({ ...input, areaPerWon: perWon * grow });
      if (pileTop(next.items) >= UNDER_TOP * 0.75) {
        pile = next;
        break;
      }
      grow = 1 + (grow - 1) / 2;
    }
  }
  // 예산 안인데 물건이 선을 넘으면 넘친 것처럼 보여서 조금씩 줄여 다시 쌓는다
  for (let i = 0; i < 4 && !input.over && !input.resting && pileTop(pile.items) < SAFE_TOP; i++) {
    perWon *= Math.min(0.96, (height - SAFE_TOP) / (height - pileTop(pile.items)));
    pile = yield* stackOnce({ ...input, areaPerWon: perWon });
  }
  // 넘친 상자인데 선에 못 미치면 넘을 때까지 키운다
  for (let i = 0; i < 4 && input.over && pileTop(pile.items) > -OVER_TOP / 2; i++) {
    perWon *= Math.min(1.35, Math.max(1.04, (height + OVER_TOP) / (height - pileTop(pile.items))));
    pile = yield* stackOnce({ ...input, areaPerWon: perWon });
  }
  return pile;
}

function* stackOnce({ size, areaPerWon: perWon, falling, resting = [] }: PileInput): Generator<void, Pile> {
  const { width, height } = size;
  const random = createRandom(falling.map((i) => i.id).join("|"));
  const engine = Engine.create({ positionIterations: 6, velocityIterations: 4 });
  engine.gravity.y = GRAVITY;
  const wall = { isStatic: true, friction: 0.6 };
  Composite.add(engine.world, [
    Bodies.rectangle(width / 2, height + 50, width + 400, 100, wall),
    Bodies.rectangle(-50, height / 2 - 1000, 100, height + 3000, wall),
    Bodies.rectangle(width + 50, height / 2 - 1000, 100, height + 3000, wall),
  ]);

  const all: Simulated[] = [];
  const add = (item: PlacedItem, hop: number): Simulated => {
    const { body, offset } = createBody(item, item.width / OBJECT_SHAPES[item.object].width);
    Composite.add(engine.world, body);
    const simulated: Simulated = {
      item,
      body,
      offset,
      frames: [],
      hop,
      drift: (random() - 0.5) * 1.4,
      bounces: 0,
      squash: 0,
      squashSpeed: 0,
      before: { x: 0, y: 0 },
    };
    all.push(simulated);
    return simulated;
  };
  for (const item of resting) add(item, 0).bounces = 2;

  let step = 0;
  const record = (s: Simulated) => {
    const { x, y } = toImagePosition(s.body, s.offset);
    s.frames.push({ t: step / 60, x, y, angle: s.body.angle, squash: s.squash });
  };
  const advance = () => {
    for (const s of all) {
      if (step % 2 === 0) record(s);
      s.before = { x: s.body.velocity.x, y: s.body.velocity.y };
    }
    Engine.update(engine, STEP_MS);
    for (const s of all) {
      const { velocity } = s.body;
      // 클레이: 부딪힌 세기만큼 눌렸다가 용수철처럼 돌아온다
      const hit = Math.max(0, s.before.y + FALL - velocity.y) + Math.abs(s.before.x - velocity.x) * 0.35;
      if (hit > 1.6) s.squashSpeed += Math.min(hit, 15) * 0.0068;
      s.squashSpeed += -s.squash * 0.115 - s.squashSpeed * 0.17;
      s.squash = Math.max(-0.16, Math.min(0.27, s.squash + s.squashSpeed));
      // 통통: 처음 부딪히면 정해 둔 높이만큼, 두 번째는 그 1/4만큼 튄다
      if (s.bounces < 2 && s.before.y > (s.bounces ? 3 : 7) && velocity.y < s.before.y * 0.55) {
        const rise = s.hop * (s.bounces ? 0.26 : 1);
        Body.setVelocity(s.body, { x: velocity.x * 0.5 + (s.bounces ? 0 : s.drift), y: -Math.sqrt(2 * FALL * rise) });
        Body.setAngularVelocity(s.body, s.body.angularVelocity * 0.6);
        s.bounces++;
      }
    }
    step++;
  };

  const leftCount = falling.filter((i) => i.kind === "left").length;
  let lastX = width / 2;
  let dropped = 0;
  for (const item of falling) {
    const box = itemSize(item.object, item.weight, perWon);
    const margin = Math.min(width / 2, Math.hypot(box.width, box.height) / 2 + 2);
    const span = width - margin * 2;
    let x = margin + random() * span;
    if (item.kind === "left") {
      // 남는 돈 물건은 서로 겹치지 않게 옆으로 나란히 떨어뜨린다
      const index = falling.slice(0, dropped).filter((i) => i.kind === "left").length;
      x = margin + (span * (((index * 2) % (leftCount || 1)) + 0.5)) / (leftCount || 1);
    } else {
      for (let i = 0; i < 6 && Math.abs(x - lastX) < Math.min(95, span / 3); i++) x = margin + random() * span;
    }
    if (resting.length > 0 && item.kind === "event") x = lowestSpot(all.map(settledShape), box.width, width).x;
    lastX = x;
    const upright = item.kind === "left" || item.kind === "event";
    const angle = upright ? 0 : (random() - 0.5) * 1.2;
    const side = Math.sqrt(item.weight * perWon);
    const hop = (item.kind === "spent" ? 62 : 30) * (70 / Math.max(side, 20)) ** 0.8 * (0.85 + random() * 0.3);
    const added = add(
      { id: item.id, object: item.object, kind: item.kind, ...box, x, y: -box.height - 60, angle },
      Math.min(hop, 90),
    );
    // 일정 물건(케이크, 맥주잔)은 넘어지면 무엇인지 알아보기 어려워서 잘 돌지 않게 한다
    if (item.kind === "event") Body.setInertia(added.body, added.body.inertia * 12);
    Body.setVelocity(added.body, { x: 0, y: 12 });
    if (!upright) Body.setAngularVelocity(added.body, (random() - 0.5) * 0.08);
    // 이미 쌓인 상자에 떨어뜨릴 때는 앞 물건이 내려앉은 뒤에 다음 자리를 고른다
    const gap = resting.length > 0 && item.kind === "event" ? 26 : dropped < 7 ? 6 : 4;
    const next = falling[dropped + 1];
    // 쓴 돈이 다 떨어지면 잠깐 쉬었다가 앞으로 쓸 돈이 떨어진다
    const pause = item.kind === "spent" && next && next.kind !== "spent" ? 26 : 0;
    for (let i = 0; i < gap + pause; i++) {
      advance();
      yield;
    }
    dropped++;
  }

  const still = () => all.every((s) => s.body.speed + Math.abs(s.body.angularSpeed) * 30 < 0.17);
  const limit = Math.max(step + 60, MAX_STEPS);
  for (let settled = 0; step < limit && settled < 6; ) {
    advance();
    settled = still() ? settled + 1 : 0;
    yield;
  }

  const playback = Math.min(PLAYBACK.max, Math.max(PLAYBACK.min, step / 60 / PLAYBACK.seconds));
  const items = all.map((s): PiledItem => {
    s.squash = 0;
    record(s);
    const last = s.frames[s.frames.length - 1];
    const frames = simplify(s.frames).map((f) => ({ ...f, t: f.t / playback }));
    return { ...s.item, x: last.x, y: last.y, angle: last.angle, frames };
  });
  return { items, duration: step / 60 / playback, areaPerWon: perWon };
}

/**
 * 점선 물건을 덜어 내 새 물건이 떨어질 자리를 만든다.
 * 나란히 있는 것끼리 빼 봐서, 폭이 span인 물건이 가장 깊이 들어가는 쪽을 고른다.
 */
export function makeRoom<T extends PlacedItem>(
  placed: T[],
  keepLeft: number,
  span: number,
  width: number,
): { resting: T[]; leaving: T[] } {
  const left = placed.filter((i) => i.kind === "left").sort((a, b) => a.x - b.x);
  const count = left.length - Math.max(0, keepLeft);
  if (count <= 0) return { resting: placed, leaving: [] };
  const shapes = new Map(placed.map((i) => [i, outline(i)]));
  let best: { depth: number; resting: T[]; leaving: T[] } | null = null;
  for (let i = 0; i + count <= left.length; i++) {
    const leaving = left.slice(i, i + count);
    const resting = placed.filter((item) => !leaving.includes(item));
    const depth = lowestSpot(resting.map((item) => shapes.get(item)!), span, width).y;
    if (!best || depth > best.depth) best = { depth, resting, leaving };
  }
  return best!;
}

function settledShape({ body }: Simulated): Point[] {
  return body.vertices.map((v) => [v.x, v.y]);
}

/** 폭이 span인 물건이 가장 깊이 내려앉을 수 있는 곳의 가운데 x와 그 높이 */
function lowestSpot(shapes: Point[][], span: number, width: number): { x: number; y: number } {
  const COLUMN = 6;
  const tops = Array.from({ length: Math.ceil(width / COLUMN) }, (_, i) => {
    const x = (i + 0.5) * COLUMN;
    return Math.min(Infinity, ...shapes.map((shape) => topAt(shape, x)));
  });
  const reach = Math.ceil(span / COLUMN);
  let best = { x: width / 2, y: -Infinity };
  for (let i = 0; i + reach <= tops.length; i++) {
    const y = Math.min(...tops.slice(i, i + reach));
    if (y > best.y) best = { x: (i + reach / 2) * COLUMN, y };
  }
  return best;
}

/** 볼록한 모양이 세로줄 x와 만나는 가장 높은 곳. 안 만나면 Infinity */
function topAt(shape: Point[], x: number): number {
  let top = Infinity;
  shape.forEach(([ax, ay], i) => {
    const [bx, by] = shape[(i + 1) % shape.length];
    if ((ax <= x && x <= bx) || (bx <= x && x <= ax)) {
      top = Math.min(top, ax === bx ? Math.min(ay, by) : ay + ((by - ay) * (x - ax)) / (bx - ax));
    }
  });
  return top;
}

/** 한 번에 끝까지 계산한다 (시험, 움직임 줄이기) */
export function stackNow(input: PileInput): Pile {
  const steps = stackItems(input);
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}

/** 직선으로 이어도 눈에 띄지 않는 장면은 뺀다. 화면에 넘기는 값이 4분의 1 안팎으로 줄어든다 */
export function simplify(frames: PileFrame[]): PileFrame[] {
  const keep: PileFrame[] = [frames[0]];
  let from = 0;
  for (let to = 2; to < frames.length; to++) {
    const a = frames[from];
    const b = frames[to];
    for (let i = from + 1; i < to; i++) {
      const f = frames[i];
      const k = (f.t - a.t) / (b.t - a.t);
      const far =
        Math.abs(a.x + (b.x - a.x) * k - f.x) > 0.6 ||
        Math.abs(a.y + (b.y - a.y) * k - f.y) > 0.6 ||
        Math.abs(a.angle + (b.angle - a.angle) * k - f.angle) > 0.012 ||
        Math.abs(a.squash + (b.squash - a.squash) * k - f.squash) > 0.012;
      if (far) {
        from = to - 1;
        keep.push(frames[from]);
        break;
      }
    }
  }
  if (frames.length > 1) keep.push(frames[frames.length - 1]);
  return keep;
}

/** 누른 자리에 있는 물건. 겹쳐 있으면 나중에 떨어진(위에 그려진) 것 */
export function itemAt(items: PlacedItem[], x: number, y: number): PlacedItem | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    const shape = OBJECT_SHAPES[item.object];
    const scale = item.width / shape.width;
    const cos = Math.cos(-item.angle);
    const sin = Math.sin(-item.angle);
    const dx = x - item.x;
    const dy = y - item.y;
    const px = (cos * dx - sin * dy) / scale;
    const py = (sin * dx + cos * dy) / scale;
    const inside = shape.hull.every(([ax, ay], j) => {
      const [bx, by] = shape.hull[(j + 1) % shape.hull.length];
      return (bx - ax) * (py - ay) - (by - ay) * (px - ax) >= 0;
    });
    if (inside) return item;
  }
  return null;
}
