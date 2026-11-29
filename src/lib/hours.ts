// Правила учёта часов: диапазон, обед, шаг 0.5, недельная норма из ставки.

import type { DayKind } from "./types";

export const MAX_DAY_HOURS = 12;
export const STEP_HOURS = 0.5;
/** Часы полной ставки в неделю (1.0 = 40 ч). */
export const BASE_WEEK_HOURS = 40;
export const MIN_RATE = 0.05;
export const MAX_RATE = 2;
/** Обед вычитается, только если день (диапазон «начало–конец») не короче 8 часов. */
export const LUNCH_MIN_DAY_HOURS = 8;
export const MAX_LUNCH_MIN = 180;
/** Быстрый выбор обеда, мин. */
export const LUNCH_PRESETS = [0, 30, 45, 60] as const;
/** Рабочих дней в неделе: на столько делится недельная норма. */
export const WORK_DAYS_PER_WEEK = 5;

const EPS = 1e-9;

/** Округление до ближайших 0.5 ч (для «+/-» кнопок). */
export function roundToStep(value: number): number {
  return Math.round(value / STEP_HOURS) * STEP_HOURS;
}

/** Валидные часы: конечное число, 0..12, кратно 0.5. */
export function isValidHours(value: unknown): value is number {
  if (typeof value !== "number" || !Number.isFinite(value)) return false;
  if (value < 0 || value > MAX_DAY_HOURS) return false;
  return Math.abs(roundToStep(value) - value) < EPS;
}

const TIME_RE = /^(\d{1,2}):(\d{2})$/;

/** "HH:MM" -> минуты от полуночи, либо null. */
function parseTimeMinutes(value: string): number | null {
  const m = TIME_RE.exec(value.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const minutes = Number(m[2]);
  if (h > 23 || minutes > 59) return null;
  return h * 60 + minutes;
}

/** Валидный обед: целое число минут 0..180. */
export function isValidLunchMin(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_LUNCH_MIN;
}

export function isDayKind(value: unknown): value is DayKind {
  return value === "work" || value === "sick";
}

/** Результат расчёта дня по диапазону и обеду. */
export interface DayCalc {
  /** Длина диапазона «начало–конец» без вычета обеда, ч. */
  grossHours: number;
  /** Обед, который реально вычтен: 0, если день короче 8 ч. */
  lunchMin: number;
  /** Итог дня после вычета обеда, округлён до 0.5 ч. */
  hours: number;
}

/**
 * Расчёт дня: диапазон «начало–конец» минус обед.
 * Диапазон через полночь ("22:00"–"02:00") — ночная смена, длительность считается
 * до конца на следующие сутки. Обед вычитается, только если сам диапазон не короче
 * 8 часов (на 4-часовом дне обеда нет). Итог округляется до 0.5 ч.
 * Возвращает null, если время неполное/некорректное или итог не укладывается в 0.5–12 ч.
 */
export function calcDay(from: string, to: string, lunchMin = 0): DayCalc | null {
  const start = parseTimeMinutes(from);
  const end = parseTimeMinutes(to);
  if (start === null || end === null) return null;
  let gross = end - start;
  if (gross <= 0) gross += 24 * 60; // переход через полночь
  const lunch = Number.isFinite(lunchMin) ? Math.max(0, lunchMin) : 0;
  const applied = lunch > 0 && gross >= LUNCH_MIN_DAY_HOURS * 60 ? lunch : 0;
  const hours = roundToStep((gross - applied) / 60);
  if (hours <= 0 || hours > MAX_DAY_HOURS) return null;
  return { grossHours: gross / 60, lunchMin: applied, hours };
}

/** Часы из диапазона времени: ("09:00", "17:30") -> 8.5; с обедом ("09:00", "18:00", 60) -> 8. */
export function hoursFromRange(from: string, to: string, lunchMin = 0): number | null {
  return calcDay(from, to, lunchMin)?.hours ?? null;
}

/** Текст «09:00–17:30» для сохранённого диапазона; null, если диапазона нет. */
export function formatTimeRange(start?: string | null, end?: string | null): string | null {
  const s = (start ?? "").trim();
  const e = (end ?? "").trim();
  if (parseTimeMinutes(s) === null || parseTimeMinutes(e) === null) return null;
  return `${s}–${e}`;
}

/** Недельная норма: переопределение или ставка × 40. */
export function resolveWeeklyNorm(rate: number, weeklyNormOverride?: number | null): number {
  if (weeklyNormOverride != null && Number.isFinite(weeklyNormOverride) && weeklyNormOverride >= 0) {
    return weeklyNormOverride;
  }
  return rate * BASE_WEEK_HOURS;
}

export function sumHours(entries: { hours: number }[]): number {
  return entries.reduce((acc, e) => acc + e.hours, 0);
}

/** Итог недели к норме: зелёный — норма и больше, жёлтый — меньше. */
export type NormStatus = "ok" | "under" | "empty";

export function normStatus(total: number, norm: number): NormStatus {
  if (total <= 0) return "empty";
  return total >= norm - EPS ? "ok" : "under";
}

export function formatHours(value: number): string {
  // 20 вместо 20.0, 7.5 остаётся 7.5
  return String(Math.round(value * 100) / 100);
}

/** Часы нормы на один рабочий день (недельная норма / 5). */
export function dailyNorm(weeklyNorm: number): number {
  return weeklyNorm / WORK_DAYS_PER_WEEK;
}

/** Баланс с явным знаком: «+2», «−1.5», «0» (настоящий минус, не дефис). */
export function formatBalance(value: number): string {
  const r = Math.round(value * 100) / 100;
  if (Math.abs(r) < 0.005) return "0";
  return `${r > 0 ? "+" : "−"}${formatHours(Math.abs(r))}`;
}
