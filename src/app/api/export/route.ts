import { errorResponse } from "@/lib/auth";
import { isValidISODate, isValidMonth } from "@/lib/dates";
import { verifyExportQuery } from "@/lib/export-link";
import { loadMonthReport } from "@/lib/report";
import { buildMonthWorkbook, exportFileName } from "@/lib/report-xlsx";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

// GET: табель за месяц в xlsx. Доступ — по подписанной ссылке из POST /api/export/link.
export async function GET(req: Request) {
  try {
    const verified = verifyExportQuery(new URL(req.url).searchParams);
    if (!verified) {
      return Response.json({ error: "Ссылка недействительна или устарела — запросите новую" }, { status: 403 });
    }
    const { month, today } = verified;
    if (!isValidMonth(month) || !isValidISODate(today)) {
      return Response.json({ error: "Некорректный месяц или дата" }, { status: 400 });
    }

    const report = await loadMonthReport(month, today);
    const file = buildMonthWorkbook(month, today, report);
    const body = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;

    return new Response(body, {
      headers: {
        "content-type": XLSX_TYPE,
        "content-disposition": `attachment; filename="${exportFileName(month)}"`,
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
