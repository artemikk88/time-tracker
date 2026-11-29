// Баланс по норме: переработка (+) / недоработка (−) относительно нормы.
//
// Правила:
//  • норма считается по будням (Пн–Пт): дневная норма = недельная / 5;
//  • больничный в будни закрывает свой день нормы (засчитывается как «дневная норма» часов),
//    в выходной ни на что не влияет;
//  • часы, отработанные в выходные, идут в плюс;
//  • в текущем месяце баланс считается нарастающим итогом до сегодняшнего дня: если сегодня
//    уже что-то отмечено, день входит в расчёт, иначе нет — неотмеченный сегодняшний день
//    не должен выглядеть недоработкой.

import { addDays, isValidISODate, monthDates, parseISODate } from "./dates";
import { dailyNorm } from "./hours";
import type { DayKind } from "./types";

export interface BalanceEntry {
  date: string; // YYYY-MM-DD
  hours: number;
  kind: DayKind;
}

export interface PeriodBalance {
  worked: number; // отработано, ч
  sickDays: number; // больничных будней в расчёте
  credit: number; // часы нормы, закрытые больничными
  expected: number; // норма к дате, ч
  balance: number; // worked + credit − expected
  cutoff: string | null; // последний учтённый день; null — период ещё не начался
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function isWeekday(iso: string): boolean {
  const dow = parseISODate(iso).getDay(); // 0 = вс, 6 = сб
  return dow >= 1 && dow <= 5;
}

/** Сколько будней (Пн–Пт) в промежутке [from, to] включительно. */
export function countWeekdays(from: string, to: string): number {
  if (from > to) return 0;
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (isWeekday(d)) n++;
  }
  return n;
}

/** Сколько часов нормы закрыто больничными: только будни, по дневной норме. */
export function sickCredit(entries: { date: string; kind: DayKind }[], weeklyNorm: number): number {
  const days = entries.filter((e) => e.kind === "sick" && isWeekday(e.date)).length;
  return round2(days * dailyNorm(weeklyNorm));
}

/** Баланс за месяц нарастающим итогом на дату `today` (YYYY-MM-DD). */
export function monthBalance(args: {
  month: string; // YYYY-MM
  entries: BalanceEntry[];
  weeklyNorm: number;
  today: string;
}): PeriodBalance {
  const { month, entries, weeklyNorm, today } = args;
  if (!isValidISODate(today)) throw new Error(`Некорректная дата: ${today}`);
  const days = monthDates(month);
  const first = days[0];
  const last = days[days.length - 1];
  const empty: PeriodBalance = { worked: 0, sickDays: 0, credit: 0, expected: 0, balance: 0, cutoff: null };

  let cutoff: string;
  if (today > last) {
    cutoff = last; // прошедший месяц — целиком
  } else if (today < first) {
    return empty; // будущий месяц
  } else {
    const todayFilled = entries.some((e) => e.date === today && (e.kind === "sick" || e.hours > 0));
    cutoff = todayFilled ? today : addDays(today, -1);
  }
  if (cutoff < first) return empty; // 1-е число, сегодня ещё пусто

  const counted = entries.filter((e) => e.date >= first && e.date <= cutoff);
  const worked = counted.filter((e) => e.kind === "work").reduce((acc, e) => acc + e.hours, 0);
  const sickDays = counted.filter((e) => e.kind === "sick" && isWeekday(e.date)).length;
  const perDay = dailyNorm(weeklyNorm);
  const credit = sickDays * perDay;
  const expected = countWeekdays(first, cutoff) * perDay;

  return {
    worked: round2(worked),
    sickDays,
    credit: round2(credit),
    expected: round2(expected),
    balance: round2(worked + credit - expected),
    cutoff,
  };
}
