// Короткоживущие подписанные ссылки на выгрузку xlsx.
//
// Скачивание в Telegram Mini App идёт через Telegram.WebApp.downloadFile(url), а такой запрос
// не может нести заголовок initData. Поэтому приложение сначала просит ссылку у авторизованного
// API, а сама выгрузка проверяет подпись ссылки (HMAC-SHA256 по токену бота) и срок её жизни.

import { createHmac, timingSafeEqual } from "node:crypto";

export const EXPORT_LINK_TTL_MS = 5 * 60 * 1000;

function secret(): string {
  // без BOT_TOKEN (демо-режим) подпись всё равно проверяется, но ключ фиксированный
  return `export-link:${process.env.BOT_TOKEN?.trim() || "demo"}`;
}

function sign(month: string, today: string, exp: number): string {
  return createHmac("sha256", secret()).update(`${month}|${today}|${exp}`).digest("hex");
}

/** Параметры запроса для ссылки: month, today, exp, sig. */
export function makeExportQuery(month: string, today: string, now = Date.now()): URLSearchParams {
  const exp = now + EXPORT_LINK_TTL_MS;
  return new URLSearchParams({ month, today, exp: String(exp), sig: sign(month, today, exp) });
}

/** Проверяет подпись и срок; возвращает month/today или null. */
export function verifyExportQuery(
  params: URLSearchParams,
  now = Date.now(),
): { month: string; today: string } | null {
  const month = params.get("month") ?? "";
  const today = params.get("today") ?? "";
  const sig = params.get("sig") ?? "";
  const exp = Number(params.get("exp"));
  if (!month || !today || !/^[0-9a-f]{64}$/.test(sig)) return null;
  if (!Number.isFinite(exp) || exp < now || exp > now + EXPORT_LINK_TTL_MS + 60_000) return null;

  const expected = Buffer.from(sign(month, today, exp), "hex");
  const actual = Buffer.from(sig, "hex");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return { month, today };
}
