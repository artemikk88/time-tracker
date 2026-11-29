// Книга xlsx за месяц: лист «Табель» (сотрудники × дни, как привычный табель учёта времени)
// и лист «Дни» (каждая запись отдельной строкой, с диапазоном и обедом).

import { isWeekday } from "@/lib/balance";
import { DAY_LABELS, formatMonth, monthDates, parseISODate } from "@/lib/dates";
import { calcDay, isDayKind } from "@/lib/hours";
import type { MonthReportUser } from "@/lib/report";
import { XS, buildXlsx, type Cell, type SheetSpec } from "@/lib/xlsx";

/** Дата YYYY-MM-DD -> серийный номер дня Excel. */
function excelSerial(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86_400_000);
}

function dayLabel(iso: string): string {
  return DAY_LABELS[(parseISODate(iso).getDay() + 6) % 7];
}

function ruDate(iso: string): string {
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
}

const kindOf = (e: { kind: string }) => (isDayKind(e.kind) ? e.kind : "work");

/** Имя файла без кириллицы (безопасно для любых клиентов). */
export function exportFileName(month: string): string {
  return `tabel-${month}.xlsx`;
}

export function buildMonthWorkbook(month: string, today: string, report: MonthReportUser[]): Buffer {
  const dates = monthDates(month);
  const title = `Табель — ${formatMonth(month)}`;

  // ---- Лист 1: табель ----
  const tabelRows: (Cell | string | number | null)[][] = [];
  tabelRows.push([{ v: title, s: XS.title }]);
  tabelRows.push([
    {
      v: `Часы по дням; Б — больничный. Обед вычтен из дней от 8 часов. Баланс — нарастающим итогом по будням (Пн–Пт) на ${ruDate(today)}; часы, проставленные вперёд, в него не входят.`,
      s: XS.note,
    },
  ]);
  tabelRows.push([]);
  tabelRows.push([
    { v: "Сотрудник", s: XS.headerLeft },
    { v: "Должность", s: XS.headerLeft },
    ...dates.map((d) => ({ v: `${Number(d.slice(8, 10))}\n${dayLabel(d)}`, s: XS.header })),
    { v: "Отработано, ч", s: XS.header },
    { v: "Больничные, ч", s: XS.header },
    { v: "Норма к дате, ч", s: XS.header },
    { v: "Баланс, ч", s: XS.header },
  ]);

  for (const r of report) {
    const byDate = new Map(r.entries.map((e) => [e.date, e]));
    tabelRows.push([
      { v: r.user.name, s: XS.text },
      { v: r.user.position ?? "", s: XS.text },
      ...dates.map((d): Cell => {
        const entry = byDate.get(d);
        const weekend = !isWeekday(d);
        if (entry && kindOf(entry) === "sick") return { v: "Б", s: XS.sick };
        if (entry && entry.hours > 0) return { v: entry.hours, s: weekend ? XS.weekendHours : XS.hours };
        return { v: null, s: weekend ? XS.weekend : XS.center };
      }),
      { v: r.total, s: XS.total },
      { v: r.balance.credit, s: XS.hours },
      { v: r.balance.expected, s: XS.hours },
      { v: r.balance.balance, s: XS.balance },
    ]);
  }

  const tabel: SheetSpec = {
    name: "Табель",
    widths: [28, 32, ...dates.map(() => 5.5), 14, 14, 15, 11],
    rows: tabelRows,
    rowHeights: { 4: 32 },
    freeze: { rows: 4, cols: 2 },
  };

  // ---- Лист 2: дни ----
  const detailRows: (Cell | string | number | null)[][] = [
    [
      { v: "Сотрудник", s: XS.headerLeft },
      { v: "Дата", s: XS.header },
      { v: "День", s: XS.header },
      { v: "Тип", s: XS.header },
      { v: "Начало", s: XS.header },
      { v: "Конец", s: XS.header },
      { v: "Обед, мин", s: XS.header },
      { v: "Часы", s: XS.header },
    ],
  ];
  for (const r of report) {
    for (const e of r.entries) {
      const sick = kindOf(e) === "sick";
      const hasRange = !sick && Boolean(e.startTime && e.endTime);
      // обед в записи — выбранный на день; вычтен он только при дне от 8 часов
      const lunch = hasRange ? (calcDay(e.startTime ?? "", e.endTime ?? "", e.lunchMin)?.lunchMin ?? 0) : 0;
      detailRows.push([
        { v: r.user.name, s: XS.text },
        { v: excelSerial(e.date), s: XS.date },
        { v: dayLabel(e.date), s: XS.center },
        { v: sick ? "Больничный" : "Работа", s: sick ? XS.sick : XS.center },
        { v: hasRange ? e.startTime : null, s: XS.center },
        { v: hasRange ? e.endTime : null, s: XS.center },
        { v: lunch, s: XS.center },
        { v: e.hours, s: XS.hours },
      ]);
    }
  }
  const details: SheetSpec = {
    name: "Дни",
    widths: [28, 12, 7, 13, 9, 9, 11, 9],
    rows: detailRows,
    freeze: { rows: 1 },
  };

  return buildXlsx([tabel, details]);
}
