// Месячный отчёт по команде: общий источник для вкладки «История» и экспорта в xlsx,
// чтобы числа в приложении и в файле всегда совпадали.

import type { DayEntry, User } from "@prisma/client";
import { db } from "@/lib/db";
import { monthBalance, type PeriodBalance } from "@/lib/balance";
import { monthDates } from "@/lib/dates";
import { isDayKind, resolveWeeklyNorm } from "@/lib/hours";
import type { DayKind } from "@/lib/types";

export interface MonthReportUser {
  user: User;
  weeklyNorm: number;
  entries: DayEntry[];
  total: number; // отработано за месяц, ч (больничные часов не дают)
  workDays: number;
  sickDays: number;
  balance: PeriodBalance;
}

export function entryKind(entry: Pick<DayEntry, "kind">): DayKind {
  return isDayKind(entry.kind) ? entry.kind : "work";
}

/** Все неархивные сотрудники с записями за месяц и балансом на дату `today`. */
export async function loadMonthReport(month: string, today: string): Promise<MonthReportUser[]> {
  const days = monthDates(month);
  const from = days[0];
  const to = days[days.length - 1];

  const [users, entries] = await Promise.all([
    db.user.findMany({ where: { archived: false }, orderBy: { name: "asc" } }),
    db.dayEntry.findMany({
      where: { date: { gte: from, lte: to }, user: { archived: false } },
      orderBy: [{ userId: "asc" }, { date: "asc" }],
    }),
  ]);

  return users.map((u) => {
    const mine = entries.filter((e) => e.userId === u.id);
    const weeklyNorm = resolveWeeklyNorm(u.rate, u.weeklyNorm);
    const balance = monthBalance({
      month,
      entries: mine.map((e) => ({ date: e.date, hours: e.hours, kind: entryKind(e) })),
      weeklyNorm,
      today,
    });
    return {
      user: u,
      weeklyNorm,
      entries: mine,
      total: mine.filter((e) => entryKind(e) === "work").reduce((acc, e) => acc + e.hours, 0),
      workDays: mine.filter((e) => entryKind(e) === "work" && e.hours > 0).length,
      sickDays: mine.filter((e) => entryKind(e) === "sick").length,
      balance,
    };
  });
}
