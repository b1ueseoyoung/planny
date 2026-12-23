// 앱 데이터(AppData + 보조 설정)를 JSON 파일로 내보내고 검증해서 가져온다.
import { z } from "zod";
import {
  CATEGORIES,
  EVENT_TYPES,
  type AppData,
  type Category,
  type FixedExpense,
  type MonthlyBudgets,
  type MonthlyGoals,
} from "./types";
import { isSupportedDate } from "./date";

const isoDateSchema = z.string().refine(isSupportedDate, "올바른 날짜 형식이 아니에요");
const monthKeySchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "올바른 월 형식이 아니에요");

const predictedItemSchema = z.object({
  category: z.enum(CATEGORIES),
  label: z.string().min(1).max(100),
  amount: z.number().int().min(0).max(1_000_000_000),
});

const eventPredictionSchema = z.object({
  title: z.string().min(1).max(200),
  startDate: isoDateSchema,
  endDate: isoDateSchema,
  eventType: z.enum(EVENT_TYPES),
  location: z.string().max(100).nullable(),
  people: z.array(z.string().max(30)).optional(),
  items: z.array(predictedItemSchema),
  reasons: z.array(z.string()),
  savingTips: z.array(z.object({ label: z.string(), amount: z.number().int().min(0) })),
});

const transactionSchema = z.object({
  id: z.string().min(1).max(100),
  date: isoDateSchema,
  amount: z.number().int().positive().max(1_000_000_000),
  category: z.enum(CATEGORIES),
  merchant: z.string().max(100),
  eventId: z.string().min(1).max(100).optional(),
});

const calendarEventSchema = z.object({
  id: z.string().min(1).max(100),
  title: z.string().min(1).max(200),
  startDate: isoDateSchema,
  endDate: isoDateSchema,
  eventType: z.enum(EVENT_TYPES),
  location: z.string().max(100).nullable(),
  people: z.array(z.string().max(30)).optional(),
  prediction: eventPredictionSchema.nullable(),
  source: z.enum(["ai", "mock"]).nullable(),
});

const fixedExpenseSchema = z.object({
  id: z.string().min(1).max(100),
  title: z.string().min(1).max(100),
  amount: z.number().int().positive().max(1_000_000_000),
  category: z.enum(CATEGORIES),
  billingDay: z.number().int().min(1).max(31),
  active: z.boolean(),
});

const adjustmentsSchema = z.partialRecord(z.enum(CATEGORIES), z.number().min(0).max(1));
const dailyBaselineSchema = z.partialRecord(z.enum(CATEGORIES), z.number().int().min(0).max(10_000_000));

const backupSchema = z.object({
  userName: z.string().max(20).default("나"),
  budget: z.number().int().min(0).max(1_000_000_000),
  transactions: z.array(transactionSchema).max(20_000),
  events: z.array(calendarEventSchema).max(5_000),
  fixedExpenses: z.array(fixedExpenseSchema).max(500).optional(),
  monthlyBudgets: z.record(monthKeySchema, z.number().int().min(0).max(1_000_000_000)).optional(),
  savedGoals: z.record(monthKeySchema, adjustmentsSchema).optional(),
  excludedCategories: z.array(z.enum(CATEGORIES)).max(CATEGORIES.length).optional(),
  dailyBaseline: dailyBaselineSchema.optional(),
});

export interface BackupExtras {
  fixedExpenses?: FixedExpense[];
  monthlyBudgets?: MonthlyBudgets;
  savedGoals?: MonthlyGoals;
  excludedCategories?: Category[];
  dailyBaseline?: Partial<Record<Category, number>>;
}

export function serializeBackup(data: AppData, extras: FixedExpense[] | BackupExtras = {}): string {
  const normalized: BackupExtras = Array.isArray(extras) ? { fixedExpenses: extras } : extras;
  return JSON.stringify(
    {
      version: 2,
      exportedAt: new Date().toISOString(),
      ...data,
      fixedExpenses: normalized.fixedExpenses ?? [],
      monthlyBudgets: normalized.monthlyBudgets ?? {},
      savedGoals: normalized.savedGoals ?? {},
      excludedCategories: normalized.excludedCategories ?? [],
      dailyBaseline: normalized.dailyBaseline ?? {},
    },
    null,
    2,
  );
}

export type ParseBackupResult =
  | {
      ok: true;
      data: AppData;
      fixedExpenses: FixedExpense[];
      monthlyBudgets: MonthlyBudgets;
      savedGoals: MonthlyGoals;
      excludedCategories: Category[];
      dailyBaseline: Partial<Record<Category, number>>;
    }
  | { ok: false; error: string };

export function parseBackupJson(raw: string): ParseBackupResult {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, error: "올바른 JSON 파일이 아니에요." };
  }

  const parsed = backupSchema.safeParse(json);
  if (!parsed.success) {
    return { ok: false, error: "Planny 백업 파일 형식과 맞지 않아요." };
  }

  const {
    userName,
    budget,
    transactions,
    events,
    fixedExpenses,
    monthlyBudgets,
    savedGoals,
    excludedCategories,
    dailyBaseline,
  } = parsed.data;
  return {
    ok: true,
    data: {
      userName: userName.trim() || "나",
      budget,
      transactions,
      events,
    },
    fixedExpenses: fixedExpenses ?? [],
    monthlyBudgets: monthlyBudgets ?? {},
    savedGoals: savedGoals ?? {},
    excludedCategories: excludedCategories ? [...new Set(excludedCategories)] : [],
    dailyBaseline: dailyBaseline ?? {},
  };
}
