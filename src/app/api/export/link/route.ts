import { z } from "zod";
import { errorResponse, getSession } from "@/lib/auth";
import { isValidISODate, isValidMonth } from "@/lib/dates";
import { makeExportQuery } from "@/lib/export-link";
import { exportFileName } from "@/lib/report-xlsx";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  month: z.string(), // YYYY-MM
  today: z.string(), // YYYY-MM-DD по часовому поясу клиента: от него зависит баланс текущего месяца
});

// POST: выдать ссылку на xlsx за месяц. Доступно любому сотруднику (данные и так открыты на чтение).
// Ссылка живёт 5 минут и подписана — её можно открыть без заголовка Telegram (downloadFile).
export async function POST(req: Request) {
  try {
    await getSession(req);
    let body: z.infer<typeof bodySchema>;
    try {
      body = bodySchema.parse(await req.json());
    } catch {
      return Response.json({ error: "Некорректный запрос" }, { status: 400 });
    }
    if (!isValidMonth(body.month) || !isValidISODate(body.today)) {
      return Response.json({ error: "Некорректный месяц или дата" }, { status: 400 });
    }
    const query = makeExportQuery(body.month, body.today);
    const url = `${new URL(req.url).origin}/api/export?${query.toString()}`;
    return Response.json({ url, fileName: exportFileName(body.month) });
  } catch (e) {
    return errorResponse(e);
  }
}
