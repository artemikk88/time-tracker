import { describe, expect, it } from "vitest";
import { EXPORT_LINK_TTL_MS, makeExportQuery, verifyExportQuery } from "@/lib/export-link";

describe("подписанные ссылки на экспорт", () => {
  it("свежая ссылка проходит проверку и возвращает месяц и дату", () => {
    const q = makeExportQuery("2026-11", "2026-11-27");
    expect(verifyExportQuery(q)).toEqual({ month: "2026-11", today: "2026-11-27" });
  });

  it("подмена месяца или даты ломает подпись", () => {
    const a = makeExportQuery("2026-11", "2026-11-27");
    a.set("month", "2026-10");
    expect(verifyExportQuery(a)).toBeNull();

    const b = makeExportQuery("2026-11", "2026-11-27");
    b.set("today", "2026-11-28");
    expect(verifyExportQuery(b)).toBeNull();
  });

  it("срок жизни ограничен", () => {
    const now = Date.now();
    const q = makeExportQuery("2026-11", "2026-11-27", now);
    expect(verifyExportQuery(q, now + EXPORT_LINK_TTL_MS - 1000)).toEqual({ month: "2026-11", today: "2026-11-27" });
    expect(verifyExportQuery(q, now + EXPORT_LINK_TTL_MS + 1000)).toBeNull();
  });

  it("нельзя продлить ссылку, подставив далёкий срок", () => {
    const q = makeExportQuery("2026-11", "2026-11-27");
    q.set("exp", String(Date.now() + 24 * 3600 * 1000));
    expect(verifyExportQuery(q)).toBeNull();
  });

  it("мусор вместо подписи отклоняется", () => {
    const q = makeExportQuery("2026-11", "2026-11-27");
    q.set("sig", "zzz");
    expect(verifyExportQuery(q)).toBeNull();
    expect(verifyExportQuery(new URLSearchParams())).toBeNull();
  });
});
