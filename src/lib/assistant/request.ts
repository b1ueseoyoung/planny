// POST /api/chat 요청 본문 검증 (Zod v4)
import * as z from "zod/v4";
import { CATEGORIES, EVENT_TYPES } from "@planny/core/types";
import { isISODate } from "../predict/schema";
import type { ChatRequest } from "@planny/core/assistant/types";

export const MAX_CHAT_BODY_BYTES = 256 * 1024;
export const MAX_QUESTION_LENGTH = 300;
const MAX_EVENTS = 300;
const MAX_TRANSACTIONS = 1500;
const MAX_FIXED = 100;
const MAX_HISTORY_TURNS = 10;
const MAX_AMOUNT = 1_000_000_000;

const isoDate = z.string().refine(isISODate, "YYYY-MM-DD 형식의 날짜여야 해요");
const amount = z.number().finite().min(0).max(MAX_AMOUNT);
const shortText = (max: number) => z.string().max(max);

const PredictedItemSchema = z.object({
  category: z.enum(CATEGORIES),
  label: shortText(60),
  amount,
});

const EventPredictionSchema = z.object({
  title: shortText(120),
  startDate: isoDate,
  endDate: isoDate,
  eventType: z.enum(EVENT_TYPES),
  location: shortText(100).nullable(),
  people: z.array(shortText(40)).max(20).optional(),
  items: z.array(PredictedItemSchema).max(20),
  reasons: z.array(shortText(200)).max(10),
  savingTips: z.array(z.object({ label: shortText(120), amount })).max(10),
});

const CalendarEventSchema = z.object({
  id: shortText(100),
  title: shortText(120),
  startDate: isoDate,
  endDate: isoDate,
  eventType: z.enum(EVENT_TYPES),
  location: shortText(100).nullable(),
  people: z.array(shortText(40)).max(20).optional(),
  prediction: EventPredictionSchema.nullable(),
  source: z.enum(["ai", "mock"]).nullable(),
});

const TransactionSchema = z.object({
  id: shortText(100),
  date: isoDate,
  merchant: shortText(120),
  amount,
  category: z.enum(CATEGORIES),
  eventId: shortText(100).optional(),
});

const AppDataSchema = z.object({
  userName: shortText(60),
  budget: amount,
  transactions: z.array(TransactionSchema).max(MAX_TRANSACTIONS),
  events: z.array(CalendarEventSchema).max(MAX_EVENTS),
});

const FixedExpenseSchema = z.object({
  id: shortText(100),
  title: shortText(100),
  amount,
  category: z.enum(CATEGORIES),
  billingDay: z.number().int().min(1).max(31),
  active: z.boolean(),
});

const MonthKeySchema = z.string().regex(/^\d{4}-\d{2}$/);
const AdjustmentsSchema = z.partialRecord(z.enum(CATEGORIES), z.number().finite().min(0).max(1));
const DailyBaselineSchema = z.partialRecord(z.enum(CATEGORIES), amount);

export const ChatRequestSchema = z.object({
  question: z
    .string()
    .trim()
    .min(1, "질문을 입력해 주세요")
    .max(MAX_QUESTION_LENGTH, `질문은 ${MAX_QUESTION_LENGTH}자까지 쓸 수 있어요`),
  today: isoDate,
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: shortText(600),
      }),
    )
    .max(MAX_HISTORY_TURNS)
    .optional(),
  data: AppDataSchema,
  fixedExpenses: z.array(FixedExpenseSchema).max(MAX_FIXED).optional(),
  monthlyBudgets: z.record(MonthKeySchema, amount).optional(),
  savedGoals: z.record(MonthKeySchema, AdjustmentsSchema).optional(),
  excludedCategories: z.array(z.enum(CATEGORIES)).max(CATEGORIES.length).optional(),
  dailyBaseline: DailyBaselineSchema.optional(),
}) satisfies z.ZodType<ChatRequest>;

export function parseChatRequest(
  body: unknown,
): { ok: true; data: ChatRequest } | { ok: false; errors: { field: string; message: string }[] } {
  const result = ChatRequestSchema.safeParse(body);
  if (result.success) return { ok: true, data: result.data };
  return {
    ok: false,
    errors: result.error.issues.slice(0, 10).map((issue) => ({
      field: issue.path.join(".") || "(본문)",
      message: issue.message,
    })),
  };
}
