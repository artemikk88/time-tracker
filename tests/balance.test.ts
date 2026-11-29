import { describe, expect, it } from "vitest";
import { countWeekdays, isWeekday, monthBalance, sickCredit } from "@/lib/balance";

// Ноябрь 2026: 1-е — воскресенье; будни: 2–6, 9–13, 16–20, 23–27, 30 (21 день)
const MONTH = "2026-11";

describe("isWeekday / countWeekdays", () => {
  it("будни и выходные", () => {
    expect(isWeekday("2026-11-16")).toBe(true); // Пн
    expect(isWeekday("2026-11-20")).toBe(true); // Пт
    expect(isWeekday("2026-11-21")).toBe(false); // Сб
    expect(isWeekday("2026-11-22")).toBe(false); // Вс
  });

  it("считает будни в промежутке включительно", () => {
    expect(countWeekdays("2026-11-16", "2026-11-22")).toBe(5);
    expect(countWeekdays("2026-11-01", "2026-11-30")).toBe(21);
    expect(countWeekdays("2026-11-21", "2026-11-22")).toBe(0);
    expect(countWeekdays("2026-11-20", "2026-11-16")).toBe(0); // перевёрнутый промежуток
  });
});

describe("sickCredit", () => {
  it("больничный в будни закрывает дневную норму, в выходные — нет", () => {
    const entries = [
      { date: "2026-11-16", kind: "sick" as const }, // Пн
      { date: "2026-11-17", kind: "sick" as const }, // Вт
      { date: "2026-11-21", kind: "sick" as const }, // Сб — не считается
      { date: "2026-11-18", kind: "work" as const },
    ];
    expect(sickCredit(entries, 20)).toBe(8); // 2 дня × 4 ч
    expect(sickCredit(entries, 40)).toBe(16);
  });
});

describe("monthBalance — прошедший месяц целиком", () => {
  it("ровно по норме — ноль", () => {
    // 21 будний день × 4 ч = 84 ч нормы при 20 ч/нед
    const entries = Array.from({ length: 21 }, (_, i) => ({
      date: `2026-11-${String(i + 1).padStart(2, "0")}`,
      hours: 0,
      kind: "work" as const,
    }));
    entries[0].hours = 84;
    const r = monthBalance({ month: MONTH, entries, weeklyNorm: 20, today: "2026-12-05" });
    expect(r.expected).toBe(84);
    expect(r.worked).toBe(84);
    expect(r.balance).toBe(0);
    expect(r.cutoff).toBe("2026-11-30");
  });

  it("переработка и недоработка", () => {
    const over = monthBalance({
      month: MONTH,
      entries: [{ date: "2026-11-02", hours: 90, kind: "work" }],
      weeklyNorm: 20,
      today: "2026-12-01",
    });
    expect(over.balance).toBe(6);
    const under = monthBalance({
      month: MONTH,
      entries: [{ date: "2026-11-02", hours: 41, kind: "work" }],
      weeklyNorm: 20,
      today: "2026-12-01",
    });
    expect(under.balance).toBe(-43);
  });

  it("больничные в будни закрывают норму, в выходные не влияют", () => {
    const r = monthBalance({
      month: MONTH,
      entries: [
        { date: "2026-11-02", hours: 0, kind: "sick" }, // Пн
        { date: "2026-11-03", hours: 0, kind: "sick" }, // Вт
        { date: "2026-11-07", hours: 0, kind: "sick" }, // Сб
      ],
      weeklyNorm: 20,
      today: "2026-12-01",
    });
    expect(r.sickDays).toBe(2);
    expect(r.credit).toBe(8);
    expect(r.worked).toBe(0);
    expect(r.balance).toBe(8 - 84);
  });

  it("часы в выходные идут в плюс", () => {
    const r = monthBalance({
      month: MONTH,
      entries: [{ date: "2026-11-21", hours: 5, kind: "work" }], // Сб
      weeklyNorm: 20,
      today: "2026-12-01",
    });
    expect(r.worked).toBe(5);
    expect(r.balance).toBe(5 - 84);
  });
});

describe("monthBalance — текущий месяц нарастающим итогом", () => {
  const entries = [
    { date: "2026-11-16", hours: 4, kind: "work" as const }, // Пн
    { date: "2026-11-17", hours: 4, kind: "work" as const }, // Вт
    { date: "2026-11-18", hours: 6, kind: "work" as const }, // Ср
    { date: "2026-11-25", hours: 8, kind: "work" as const }, // заполнено вперёд
  ];

  it("сегодня заполнено: день входит и в часы, и в норму", () => {
    const r = monthBalance({ month: MONTH, entries, weeklyNorm: 20, today: "2026-11-18" });
    // будни с 1-го по 18-е: 2–6, 9–13, 16–18 = 13 дней × 4 = 52
    expect(r.cutoff).toBe("2026-11-18");
    expect(r.expected).toBe(52);
    expect(r.worked).toBe(14); // 25-е ещё не наступило и не считается
    expect(r.balance).toBe(14 - 52);
  });

  it("сегодня ещё пусто: считается до вчерашнего дня", () => {
    const r = monthBalance({ month: MONTH, entries, weeklyNorm: 20, today: "2026-11-19" });
    expect(r.cutoff).toBe("2026-11-18");
    expect(r.expected).toBe(52);
    expect(r.worked).toBe(14);
  });

  it("сегодня отмечен больничный — день входит в расчёт", () => {
    const r = monthBalance({
      month: MONTH,
      entries: [{ date: "2026-11-19", hours: 0, kind: "sick" }],
      weeklyNorm: 20,
      today: "2026-11-19",
    });
    expect(r.cutoff).toBe("2026-11-19");
    expect(r.sickDays).toBe(1);
    expect(r.credit).toBe(4);
  });

  it("первое число и пустой сегодняшний день — расчёта ещё нет", () => {
    const r = monthBalance({ month: MONTH, entries: [], weeklyNorm: 20, today: "2026-11-01" });
    expect(r.cutoff).toBeNull();
    expect(r.balance).toBe(0);
  });

  it("будущий месяц — нули", () => {
    const r = monthBalance({
      month: "2026-12",
      entries: [{ date: "2026-12-07", hours: 8, kind: "work" }],
      weeklyNorm: 20,
      today: "2026-11-28",
    });
    expect(r).toEqual({ worked: 0, sickDays: 0, credit: 0, expected: 0, balance: 0, cutoff: null });
  });
});
