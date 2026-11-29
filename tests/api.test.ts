// Интеграционные тесты API: работают с реальной SQLite-тестовой БД (db/test.db).
// Запуск: bun run test:prepare && bun run test

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as getMe, PATCH as patchMe } from "@/app/api/me/route";
import { GET as getHours, PUT as putHours } from "@/app/api/hours/route";
import { GET as getTeam } from "@/app/api/team/route";
import { GET as getHistory } from "@/app/api/history/route";
import { GET as getExport } from "@/app/api/export/route";
import { POST as postExportLink } from "@/app/api/export/link/route";
import { POST as postArchive } from "@/app/api/admin/archive/route";
import { db } from "@/lib/db";
import { addDays, monthDates } from "@/lib/dates";
import { makeExportQuery } from "@/lib/export-link";
import type { PublicUser, TeamMember } from "@/lib/types";

const WEEK_MONDAY = "2026-11-16";
const WEEK_SUNDAY = "2026-11-22";
const MONTH = "2026-11";

function jsonRequest(path: string, method: string, body: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method,
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

function getRequest(path: string): Request {
  return new Request(`http://localhost${path}`);
}

let me: PublicUser;

async function teamUsers(): Promise<TeamMember[]> {
  const res = await getTeam(getRequest(`/api/team?week=${WEEK_MONDAY}`));
  expect(res.status).toBe(200);
  return (await res.json()).users as TeamMember[];
}

beforeAll(async () => {
  await db.dayEntry.deleteMany({});
  await db.user.deleteMany({});
});

afterAll(async () => {
  await db.$disconnect();
});

describe("GET /api/me — демо-сессия", () => {
  it("создаёт демо-пользователя с нормой из ставки", async () => {
    const res = await getMe(getRequest("/api/me"));
    expect(res.status).toBe(200);
    const body = await res.json();
    me = body.user;
    expect(body.isDemo).toBe(true);
    expect(me.rate).toBe(0.5);
    expect(me.resolvedNorm).toBe(20);
    expect(me.isAdmin).toBe(true);
  });

  it("демо-команда засеяна: Анна, Пётр, Мария", async () => {
    const users = await teamUsers();
    const names = users.map((u) => u.name);
    expect(names).toContain("Анна Смирнова");
    expect(names).toContain("Пётр Козлов");
    expect(names).toContain("Мария Иванова");
    expect(names).toContain("Демо Сотрудник");
  });
});

describe("PATCH /api/me — профиль", () => {
  it("обновляет должность, ставку и свою норму", async () => {
    const res = await patchMe(
      jsonRequest("/api/me", "PATCH", { position: "Разработчик", rate: 0.25, weeklyNorm: 24 }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.user.position).toBe("Разработчик");
    expect(body.user.resolvedNorm).toBe(24); // своя норма приоритетнее
  });

  it("сброс своей нормы возвращает норму из ставки", async () => {
    const res = await patchMe(jsonRequest("/api/me", "PATCH", { rate: 0.5, weeklyNorm: null }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.user.weeklyNorm).toBeNull();
    expect(body.user.resolvedNorm).toBe(20);
  });

  it("отклоняет некорректную ставку", async () => {
    const res = await patchMe(jsonRequest("/api/me", "PATCH", { rate: 5 }));
    expect(res.status).toBe(400);
  });
});

describe("PUT/GET /api/hours — сохранение недели", () => {
  it("сохраняет диапазоны времени и считает часы сам, пустые дни не хранятся", async () => {
    const res = await putHours(
      jsonRequest("/api/hours", "PUT", {
        from: WEEK_MONDAY,
        to: WEEK_SUNDAY,
        entries: [
          { date: "2026-11-16", startTime: "09:00", endTime: "17:00" }, // 8 ч
          { date: "2026-11-17", startTime: "09:00", endTime: "13:30" }, // 4.5 ч
          { date: "2026-11-18", startTime: null, endTime: null }, // день без работы
          { date: "2026-11-22", startTime: "22:00", endTime: "02:00" }, // ночная смена, 4 ч
        ],
      }),
    );
    expect(res.status).toBe(200);

    const read = await getHours(getRequest(`/api/hours?from=${WEEK_MONDAY}&to=${WEEK_SUNDAY}`));
    const body = await read.json();
    const byDate = new Map<string, { date: string; hours: number; startTime: string | null; endTime: string | null; kind: string; lunchMin: number }>(
      body.entries.map((e: { date: string }) => [e.date, e]),
    );
    expect(byDate.get("2026-11-16")).toEqual({
      date: "2026-11-16",
      hours: 8,
      startTime: "09:00",
      endTime: "17:00",
      kind: "work",
      lunchMin: 0,
    });
    expect(byDate.get("2026-11-17")?.hours).toBe(4.5);
    expect(byDate.get("2026-11-22")).toEqual({
      date: "2026-11-22",
      hours: 4,
      startTime: "22:00",
      endTime: "02:00",
      kind: "work",
      lunchMin: 0,
    });
    expect(byDate.has("2026-11-18")).toBe(false); // пустой день удалён
    expect(body.entries).toHaveLength(3);
  });

  it("повторное сохранение заменяет данные недели целиком", async () => {
    const res = await putHours(
      jsonRequest("/api/hours", "PUT", {
        from: WEEK_MONDAY,
        to: WEEK_SUNDAY,
        entries: [{ date: "2026-11-16", startTime: "10:00", endTime: "16:00" }],
      }),
    );
    expect(res.status).toBe(200);
    const read = await getHours(getRequest(`/api/hours?from=${WEEK_MONDAY}&to=${WEEK_SUNDAY}`));
    const body = await read.json();
    expect(body.entries).toHaveLength(1);
    expect(body.entries[0]).toEqual({
      date: "2026-11-16",
      hours: 6,
      startTime: "10:00",
      endTime: "16:00",
      kind: "work",
      lunchMin: 0,
    });
  });

  it("принимает запись «просто часы» без диапазона (совместимость со старыми данными)", async () => {
    const res = await putHours(
      jsonRequest("/api/hours", "PUT", {
        from: WEEK_MONDAY,
        to: WEEK_SUNDAY,
        entries: [
          { date: "2026-11-16", startTime: "09:00", endTime: "17:00" },
          { date: "2026-11-19", hours: 5 },
        ],
      }),
    );
    expect(res.status).toBe(200);
    const read = await getHours(getRequest(`/api/hours?from=${WEEK_MONDAY}&to=${WEEK_SUNDAY}`));
    const body = await read.json();
    expect(body.entries).toHaveLength(2); // Пн с диапазоном + Чт «просто часы»
    expect(body.entries.find((e: { date: string }) => e.date === "2026-11-19")).toEqual({
      date: "2026-11-19",
      hours: 5,
      startTime: null,
      endTime: null,
      kind: "work",
      lunchMin: 0,
    });
    // запись с диапазоном не потерялась
    expect(body.entries.find((e: { date: string }) => e.date === "2026-11-16")?.startTime).toBe("09:00");
  });

  it("читать чужие часы можно, а мои сохранения их не трогают", async () => {
    const users = await teamUsers();
    const anna = users.find((u) => u.name === "Анна Смирнова")!;
    const before = await (
      await getHours(getRequest(`/api/hours?userId=${anna.id}&from=${WEEK_MONDAY}&to=${WEEK_SUNDAY}`))
    ).json();

    expect(before.entries.length).toBeGreaterThan(0); // часы Анны засеяны

    // Сохраняем свою неделю — это не должно влиять на данные Анны
    const put = await putHours(
      jsonRequest("/api/hours", "PUT", {
        from: WEEK_MONDAY,
        to: WEEK_SUNDAY,
        entries: [{ date: "2026-11-16", startTime: "09:00", endTime: "12:00" }],
      }),
    );
    expect(put.status).toBe(200);

    const after = await (
      await getHours(getRequest(`/api/hours?userId=${anna.id}&from=${WEEK_MONDAY}&to=${WEEK_SUNDAY}`))
    ).json();
    expect(after.entries).toEqual(before.entries);
  });

  it("отклоняет диапазоны вне лимитов, половинки и даты вне периода", async () => {
    const cases: unknown[] = [
      { from: WEEK_MONDAY, to: WEEK_SUNDAY, entries: [{ date: "2026-11-16", startTime: "09:00", endTime: "22:00" }] }, // 13 ч > 12
      { from: WEEK_MONDAY, to: WEEK_SUNDAY, entries: [{ date: "2026-11-16", startTime: "09:00", endTime: "09:14" }] }, // < 0.5 ч
      { from: WEEK_MONDAY, to: WEEK_SUNDAY, entries: [{ date: "2026-11-16", startTime: "09:00", endTime: "09:00" }] }, // «24 ч»
      { from: WEEK_MONDAY, to: WEEK_SUNDAY, entries: [{ date: "2026-11-16", startTime: "09:00" }] }, // нет конца
      { from: WEEK_MONDAY, to: WEEK_SUNDAY, entries: [{ date: "2026-11-16", endTime: "18:00" }] }, // нет начала
      { from: WEEK_MONDAY, to: WEEK_SUNDAY, entries: [{ date: "2026-11-16", startTime: "25:00", endTime: "26:00" }] }, // кривое время
      { from: WEEK_MONDAY, to: WEEK_SUNDAY, entries: [{ date: "2026-11-10", startTime: "09:00", endTime: "13:00" }] }, // вне периода
      { from: WEEK_MONDAY, to: WEEK_SUNDAY, entries: [{ date: "2026-02-30", startTime: "09:00", endTime: "13:00" }] }, // нет такой даты
      { from: WEEK_MONDAY, to: WEEK_SUNDAY, entries: [] },
    ];
    for (const body of cases) {
      const res = await putHours(jsonRequest("/api/hours", "PUT", body));
      expect(res.status).toBe(400);
    }
  });

  it("отклоняет период больше 31 дня", async () => {
    const res = await putHours(
      jsonRequest("/api/hours", "PUT", {
        from: "2026-01-01",
        to: "2026-03-01",
        entries: [{ date: "2026-01-05", startTime: "09:00", endTime: "13:00" }],
      }),
    );
    expect(res.status).toBe(400);
  });
});

describe("GET /api/team — суммы за неделю", () => {
  it("считает weekTotal демо-пользователя после сохранения", async () => {
    // Перезапишем неделю заранее известным значением, чтобы тест не зависел от порядка
    const put = await putHours(
      jsonRequest("/api/hours", "PUT", {
        from: WEEK_MONDAY,
        to: WEEK_SUNDAY,
        entries: [
          { date: "2026-11-16", startTime: "08:00", endTime: "12:00" }, // 4 ч
          { date: "2026-11-17", startTime: "10:00", endTime: "12:00" }, // 2 ч
        ],
      }),
    );
    expect(put.status).toBe(200);

    const users = await teamUsers();
    const demo = users.find((u) => u.id === me.id)!;
    expect(demo.weekTotal).toBe(6);
    expect(demo.resolvedNorm).toBe(20);
  });
});

describe("PATCH /api/me — обед по умолчанию", () => {
  it("сохраняет обед по умолчанию в профиле", async () => {
    const res = await patchMe(jsonRequest("/api/me", "PATCH", { defaultLunchMin: 60 }));
    expect(res.status).toBe(200);
    expect((await res.json()).user.defaultLunchMin).toBe(60);
    const me2 = await (await getMe(getRequest("/api/me"))).json();
    expect(me2.user.defaultLunchMin).toBe(60);
    await patchMe(jsonRequest("/api/me", "PATCH", { defaultLunchMin: 0 }));
  });

  it("отклоняет отрицательный, слишком большой и нецелый обед", async () => {
    for (const defaultLunchMin of [-1, 181, 30.5]) {
      const res = await patchMe(jsonRequest("/api/me", "PATCH", { defaultLunchMin }));
      expect(res.status).toBe(400);
    }
  });
});

describe("PUT/GET /api/hours — обед и больничный", () => {
  async function readWeek() {
    const read = await getHours(getRequest(`/api/hours?from=${WEEK_MONDAY}&to=${WEEK_SUNDAY}`));
    return (await read.json()).entries as {
      date: string;
      hours: number;
      startTime: string | null;
      endTime: string | null;
      kind: string;
      lunchMin: number;
    }[];
  }

  it("вычитает обед только из дня от 8 ч и хранит выбранный обед", async () => {
    const res = await putHours(
      jsonRequest("/api/hours", "PUT", {
        from: WEEK_MONDAY,
        to: WEEK_SUNDAY,
        entries: [
          { date: "2026-11-16", startTime: "09:00", endTime: "18:00", lunchMin: 60 }, // 9 ч − 1 ч = 8 ч
          { date: "2026-11-17", startTime: "09:00", endTime: "13:00", lunchMin: 60 }, // 4 ч: обеда нет
          { date: "2026-11-18", startTime: "09:00", endTime: "17:00", lunchMin: 30 }, // ровно 8 ч: 7.5 ч
        ],
      }),
    );
    expect(res.status).toBe(200);
    const byDate = new Map((await readWeek()).map((e) => [e.date, e]));
    expect(byDate.get("2026-11-16")?.hours).toBe(8);
    expect(byDate.get("2026-11-16")?.lunchMin).toBe(60);
    expect(byDate.get("2026-11-17")?.hours).toBe(4); // обед выбран, но не вычтен
    expect(byDate.get("2026-11-17")?.lunchMin).toBe(60);
    expect(byDate.get("2026-11-18")?.hours).toBe(7.5);
  });

  it("лимит 12 ч действует на итог после обеда", async () => {
    const ok = await putHours(
      jsonRequest("/api/hours", "PUT", {
        from: WEEK_MONDAY,
        to: WEEK_SUNDAY,
        entries: [{ date: "2026-11-16", startTime: "08:00", endTime: "21:00", lunchMin: 60 }], // 13 ч − 1 ч
      }),
    );
    expect(ok.status).toBe(200);
    expect((await readWeek())[0].hours).toBe(12);

    const tooLong = await putHours(
      jsonRequest("/api/hours", "PUT", {
        from: WEEK_MONDAY,
        to: WEEK_SUNDAY,
        entries: [{ date: "2026-11-16", startTime: "08:00", endTime: "21:00" }], // 13 ч без обеда
      }),
    );
    expect(tooLong.status).toBe(400);
  });

  it("больничный хранится без часов и диапазона, пустой день не хранится", async () => {
    const res = await putHours(
      jsonRequest("/api/hours", "PUT", {
        from: WEEK_MONDAY,
        to: WEEK_SUNDAY,
        entries: [
          { date: "2026-11-16", kind: "sick", startTime: "09:00", endTime: "18:00", lunchMin: 60 }, // диапазон игнорируется
          { date: "2026-11-17", startTime: "09:00", endTime: "13:00" },
          { date: "2026-11-18" },
        ],
      }),
    );
    expect(res.status).toBe(200);
    const entries = await readWeek();
    expect(entries).toHaveLength(2);
    expect(entries.find((e) => e.date === "2026-11-16")).toEqual({
      date: "2026-11-16",
      hours: 0,
      startTime: null,
      endTime: null,
      kind: "sick",
      lunchMin: 0,
    });
    expect(entries.find((e) => e.date === "2026-11-17")?.kind).toBe("work");
  });

  it("повторное сохранение недели убирает больничный", async () => {
    const res = await putHours(
      jsonRequest("/api/hours", "PUT", {
        from: WEEK_MONDAY,
        to: WEEK_SUNDAY,
        entries: [{ date: "2026-11-16", startTime: "09:00", endTime: "13:00" }],
      }),
    );
    expect(res.status).toBe(200);
    const entries = await readWeek();
    expect(entries).toHaveLength(1);
    expect(entries[0].kind).toBe("work");
  });

  it("отклоняет некорректный обед и неизвестный тип дня", async () => {
    const cases: unknown[] = [
      { date: "2026-11-16", startTime: "09:00", endTime: "18:00", lunchMin: 181 },
      { date: "2026-11-16", startTime: "09:00", endTime: "18:00", lunchMin: -5 },
      { date: "2026-11-16", startTime: "09:00", endTime: "18:00", lunchMin: 30.5 },
      { date: "2026-11-16", kind: "vacation" },
    ];
    for (const entry of cases) {
      const res = await putHours(
        jsonRequest("/api/hours", "PUT", { from: WEEK_MONDAY, to: WEEK_SUNDAY, entries: [entry] }),
      );
      expect(res.status).toBe(400);
    }
  });
});

describe("GET /api/team — больничные закрывают норму", () => {
  it("считает больничные будни и часы нормы, выходной не засчитывается", async () => {
    const put = await putHours(
      jsonRequest("/api/hours", "PUT", {
        from: WEEK_MONDAY,
        to: WEEK_SUNDAY,
        entries: [
          { date: "2026-11-16", kind: "sick" }, // Пн
          { date: "2026-11-17", startTime: "09:00", endTime: "13:00" }, // 4 ч
          { date: "2026-11-21", kind: "sick" }, // Сб
        ],
      }),
    );
    expect(put.status).toBe(200);
    const demo = (await teamUsers()).find((u) => u.id === me.id)!;
    expect(demo.weekTotal).toBe(4);
    expect(demo.weekSickDays).toBe(2);
    expect(demo.weekCredit).toBe(4); // только будний больничный: 20 ч / 5
  });
});

describe("GET /api/history — баланс по норме", () => {
  async function historyOf(today: string) {
    const res = await getHistory(getRequest(`/api/history?month=${MONTH}&today=${today}`));
    expect(res.status).toBe(200);
    const body = await res.json();
    return (body.users as {
      id: string;
      total: number;
      workDays: number;
      sickDays: number;
      credit: number;
      expected: number;
      balance: number;
    }[]).find((u) => u.id === me.id)!;
  }

  it("считает баланс месяца нарастающим итогом (норма 20 ч в неделю)", async () => {
    // чистим месяц демо-пользователя, чтобы тест не зависел от засеянных недель
    await db.dayEntry.deleteMany({ where: { userId: me.id, date: { gte: "2026-11-01", lte: "2026-11-30" } } });
    const put = await putHours(
      jsonRequest("/api/hours", "PUT", {
        from: WEEK_MONDAY,
        to: WEEK_SUNDAY,
        entries: [
          { date: "2026-11-16", kind: "sick" }, // Пн: закрывает 4 ч нормы
          { date: "2026-11-17", startTime: "09:00", endTime: "13:00" }, // Вт: 4 ч
          { date: "2026-11-18", startTime: "09:00", endTime: "17:00", lunchMin: 60 }, // Ср: 8 ч − 1 ч = 7 ч
        ],
      }),
    );
    expect(put.status).toBe(200);

    // сегодня — среда 18-го (день заполнен): будни 1–18 ноября = 13 дней × 4 ч = 52 ч нормы
    const mid = await historyOf("2026-11-18");
    expect(mid.total).toBe(11);
    expect(mid.workDays).toBe(2);
    expect(mid.sickDays).toBe(1);
    expect(mid.credit).toBe(4);
    expect(mid.expected).toBe(52);
    expect(mid.balance).toBe(11 + 4 - 52);

    // месяц закончился: целиком 21 будний день × 4 ч = 84 ч нормы
    const done = await historyOf("2026-12-05");
    expect(done.expected).toBe(84);
    expect(done.balance).toBe(11 + 4 - 84);
  });

  it("отклоняет некорректную дату", async () => {
    const res = await getHistory(getRequest(`/api/history?month=${MONTH}&today=2026-13-45`));
    expect(res.status).toBe(400);
  });
});

describe("экспорт xlsx", () => {
  it("выдаёт подписанную ссылку, по которой скачивается файл xlsx", async () => {
    const res = await postExportLink(jsonRequest("/api/export/link", "POST", { month: MONTH, today: "2026-11-27" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.fileName).toBe("tabel-2026-11.xlsx");
    expect(body.url).toContain("/api/export?");

    const file = await getExport(new Request(body.url));
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toContain("spreadsheetml");
    expect(file.headers.get("content-disposition")).toContain("tabel-2026-11.xlsx");
    const bytes = new Uint8Array(await file.arrayBuffer());
    expect(bytes.length).toBeGreaterThan(1000);
    expect([bytes[0], bytes[1]]).toEqual([0x50, 0x4b]); // «PK» — zip-контейнер xlsx
  });

  it("не отдаёт файл без подписи, с чужой подписью или по просроченной ссылке", async () => {
    const noSig = await getExport(getRequest(`/api/export?month=${MONTH}&today=2026-11-27`));
    expect(noSig.status).toBe(403);

    const forged = await getExport(
      getRequest(`/api/export?month=${MONTH}&today=2026-11-27&exp=${Date.now() + 60_000}&sig=${"0".repeat(64)}`),
    );
    expect(forged.status).toBe(403);

    const expired = makeExportQuery(MONTH, "2026-11-27", Date.now() - 10 * 60_000);
    const old = await getExport(getRequest(`/api/export?${expired.toString()}`));
    expect(old.status).toBe(403);
  });

  it("подпись привязана к месяцу: подмена месяца не проходит", async () => {
    const q = makeExportQuery(MONTH, "2026-11-27");
    q.set("month", "2026-10");
    const res = await getExport(getRequest(`/api/export?${q.toString()}`));
    expect(res.status).toBe(403);
  });

  it("не выдаёт ссылку для некорректного месяца", async () => {
    const res = await postExportLink(jsonRequest("/api/export/link", "POST", { month: "2026-13", today: "2026-11-27" }));
    expect(res.status).toBe(400);
  });
});

describe("GET /api/history и архивация", () => {
  it("месячный итог совпадает с данными БД", async () => {
    const res = await getHistory(getRequest(`/api/history?month=${MONTH}`));
    expect(res.status).toBe(200);
    const body = await res.json();
    const demo = (body.users as { id: string; total: number; workDays: number; days: unknown[] }[]).find((u) => u.id === me.id)!;
    const monthDays = monthDates(MONTH);
    const dbEntries = await db.dayEntry.findMany({
      where: { userId: me.id, date: { gte: monthDays[0], lte: monthDays[monthDays.length - 1] } },
    });
    const dbTotal = dbEntries.reduce((acc, e) => acc + e.hours, 0);
    expect(demo.total).toBe(dbTotal);
    expect(demo.workDays).toBe(dbEntries.filter((e) => e.kind === "work" && e.hours > 0).length);
  });

  it("заархивированный сотрудник исчезает из команды и истории", async () => {
    const users = await teamUsers();
    const petr = users.find((u) => u.name === "Пётр Козлов")!;
    expect(petr).toBeDefined();

    const arch = await postArchive(jsonRequest("/api/admin/archive", "POST", { userId: petr.id, archived: true }));
    expect(arch.status).toBe(200);

    const afterArchive = await teamUsers();
    expect(afterArchive.find((u) => u.id === petr.id)).toBeUndefined();

    const history = await getHistory(getRequest(`/api/history?month=${MONTH}`));
    const historyBody = await history.json();
    expect((historyBody.users as { id: string }[]).find((u) => u.id === petr.id)).toBeUndefined();
  });

  it("архивировать себя нельзя, вернуть профиль можно", async () => {
    const selfArchive = await postArchive(jsonRequest("/api/admin/archive", "POST", { userId: me.id, archived: true }));
    expect(selfArchive.status).toBe(400);

    const users = await teamUsers();
    const petr = (await db.user.findUnique({ where: { telegramId: "demo-petr" } }))!;
    const restore = await postArchive(jsonRequest("/api/admin/archive", "POST", { userId: petr.id, archived: false }));
    expect(restore.status).toBe(200);
    expect((await teamUsers()).find((u) => u.id === petr.id)).toBeDefined();
  });
});
