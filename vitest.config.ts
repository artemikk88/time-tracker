import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Конфиг тестов: алиас «@/» на src и подготовка окружения (отдельная SQLite-БД, демо-режим).
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    setupFiles: ["./tests/setup.ts"],
    // api.test.ts работает с одной общей тестовой БД — файлы не запускаем параллельно
    fileParallelism: false,
  },
});
