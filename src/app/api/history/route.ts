import { errorResponse, getSession, toPublicUser } from "@/lib/auth";
import { formatDayShort, isValidISODate, isValidMonth, toISODate } from "@/lib/dates";
import { entryKind, loadMonthReport } from "@/lib/report";

export const dynamic = "force-dynamic";

// GET: история за месяц — по каждому сотруднику дни, итог и баланс по норме. Просмотр доступен всем.
// today (YYYY-MM-DD) — «сегодня» по часовому поясу клиента: баланс текущего месяца считается до него.
export async function GET(req: Request) {
  try {
    await getSession(req);
    const { searchParams } = new URL(req.url);
    const month = searchParams.get("month") ?? "";
    if (!isValidMonth(month)) {
      return Response.json({ error: "Некорректный месяц" }, { status: 400 });
    }
    const todayParam = searchParams.get("today");
    if (todayParam !== null && !isValidISODate(todayParam)) {
      return Response.json({ error: "Некорректная дата" }, { status: 400 });
    }
    const today = todayParam ?? toISODate(new Date());

    const report = await loadMonthReport(month, today);
    const users = report.map((r) => ({
      ...toPublicUser(r.user),
      total: r.total,
      workDays: r.workDays,
      sickDays: r.sickDays,
      credit: r.balance.credit,
      expected: r.balance.expected,
      balance: r.balance.balance,
      cutoff: r.balance.cutoff,
      days: r.entries.map((e) => ({
        date: e.date,
        dayLabel: formatDayShort(e.date),
        hours: e.hours,
        startTime: e.startTime,
        endTime: e.endTime,
        kind: entryKind(e),
        lunchMin: e.lunchMin,
      })),
    }));

    return Response.json({ month, users });
  } catch (e) {
    return errorResponse(e);
  }
}
