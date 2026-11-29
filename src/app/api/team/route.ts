import { errorResponse, getSession, toPublicUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { addDays, isValidISODate, startOfWeek } from "@/lib/dates";
import { sickCredit } from "@/lib/balance";
import { isDayKind } from "@/lib/hours";
import type { DayKind } from "@/lib/types";

export const dynamic = "force-dynamic";

// GET: команда с суммами часов за неделю. Просмотр доступен всем, редактирование — нет.
// weekTotal — отработанные часы; больничные будни закрывают дневную норму (weekCredit).
export async function GET(req: Request) {
  try {
    await getSession(req);
    const { searchParams } = new URL(req.url);
    const weekParam = searchParams.get("week");
    if (!weekParam || !isValidISODate(weekParam)) {
      return Response.json({ error: "Некорректная дата недели" }, { status: 400 });
    }

    const monday = startOfWeek(weekParam);
    const to = addDays(monday, 6);
    const archivedOnly = searchParams.get("archived") === "1";

    const [users, entries] = await Promise.all([
      db.user.findMany({ where: { archived: archivedOnly }, orderBy: { name: "asc" } }),
      db.dayEntry.findMany({ where: { date: { gte: monday, lte: to } } }),
    ]);

    const byUser = new Map<string, { date: string; hours: number; kind: DayKind }[]>();
    for (const entry of entries) {
      const list = byUser.get(entry.userId) ?? [];
      list.push({ date: entry.date, hours: entry.hours, kind: isDayKind(entry.kind) ? entry.kind : "work" });
      byUser.set(entry.userId, list);
    }

    return Response.json({
      week: monday,
      users: users.map((u) => {
        const mine = byUser.get(u.id) ?? [];
        const pub = toPublicUser(u);
        return {
          ...pub,
          weekTotal: mine.filter((e) => e.kind === "work").reduce((acc, e) => acc + e.hours, 0),
          weekSickDays: mine.filter((e) => e.kind === "sick").length,
          weekCredit: sickCredit(mine, pub.resolvedNorm),
        };
      }),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
