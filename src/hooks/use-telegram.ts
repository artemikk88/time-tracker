"use client";

import { useEffect, useState } from "react";
import type { TelegramWebApp } from "@/types/telegram";

export function getWebApp(): TelegramWebApp | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return window.Telegram?.WebApp;
  } catch {
    return undefined;
  }
}

/** Цвета шапки Telegram и фона — те же, что --background / --card в globals.css. */
const THEME_COLORS = {
  light: { background: "#f4f6fa", bar: "#ffffff" },
  dark: { background: "#0e1116", bar: "#161a21" },
} as const;

/**
 * Инициализирует Telegram Mini App (ready/expand) и синхронизирует тему:
 * внутри Telegram — colorScheme из клиента, в браузере — системная.
 * Шапку и фон Telegram красим под приложение, чтобы не было чёрной полосы над страницей.
 */
export function useTelegramTheme(): "light" | "dark" {
  const [scheme, setScheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    const wa = getWebApp();
    wa?.ready();
    wa?.expand();

    const media =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-color-scheme: dark)")
        : null;

    const apply = () => {
      // colorScheme доверяем только внутри настоящего Telegram (initData непуст):
      // в обычном браузере скрипт telegram-web-app.js тоже определяет WebApp,
      // но всегда с colorScheme: 'light', что перекрывало бы системную тему.
      const insideTelegram = Boolean(wa?.initData);
      const next: "light" | "dark" = insideTelegram
        ? (wa?.colorScheme ?? "light")
        : media?.matches
          ? "dark"
          : "light";
      setScheme(next);
      document.documentElement.classList.toggle("dark", next === "dark");

      if (insideTelegram) {
        try {
          wa?.setHeaderColor?.(THEME_COLORS[next].background);
          wa?.setBackgroundColor?.(THEME_COLORS[next].background);
          wa?.setBottomBarColor?.(THEME_COLORS[next].bar);
        } catch {
          // старые версии клиента не умеют красить шапку — не критично
        }
      }
    };

    apply();
    wa?.onEvent?.("themeChanged", apply);
    media?.addEventListener?.("change", apply);
    return () => {
      wa?.offEvent?.("themeChanged", apply);
      media?.removeEventListener?.("change", apply);
    };
  }, []);

  return scheme;
}

/** Лёгкая тактильная отдача в Telegram; вне Telegram и на старых клиентах ничего не делает. */
export function haptic(kind: "select" | "success" | "error"): void {
  const h = getWebApp()?.HapticFeedback;
  try {
    if (kind === "select") h?.selectionChanged?.();
    else h?.notificationOccurred?.(kind);
  } catch {
    // не критично
  }
}

/**
 * Скачивание файла по ссылке. В Telegram — нативный диалог сохранения (downloadFile, Bot API 8.0+),
 * на старых клиентах — открытие во внешнем браузере; вне Telegram — обычная загрузка.
 */
export function openDownload(url: string, fileName: string): void {
  const wa = getWebApp();
  if (wa?.initData) {
    if (typeof wa.downloadFile === "function" && (wa.isVersionAtLeast?.("8.0") ?? false)) {
      wa.downloadFile({ url, file_name: fileName });
      return;
    }
    if (typeof wa.openLink === "function") {
      wa.openLink(url);
      return;
    }
  }
  window.location.assign(url);
}
