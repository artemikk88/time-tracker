"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { WeekNav } from "@/components/app/week-nav";
import { haptic } from "@/hooks/use-telegram";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api-client";
import { isWeekday } from "@/lib/balance";
import { cn } from "@/lib/utils";
import { DAY_LABELS, addDays, formatDayShort, formatWeekRange, startOfWeek, toISODate, weekDates } from "@/lib/dates";
import {
  LUNCH_MIN_DAY_HOURS,
  LUNCH_PRESETS,
  MAX_DAY_HOURS,
  calcDay,
  dailyNorm,
  formatHours,
  formatTimeRange,
  hoursFromRange,
  normStatus,
  sumHours,
} from "@/lib/hours";
import type { DayEntryDto, DayKind, PublicUser } from "@/lib/types";

interface WeekTabProps {
  user: PublicUser;
}

/** Состояние ввода одного дня. lunch === null — обед не выбирали, берётся обед по умолчанию из профиля.
 * legacyHours — часы из БД для старых записей без диапазона (пока день не отредактирован заново). */
interface DayInput {
  kind: DayKind;
  start: string;
  end: string;
  lunch: number | null;
  legacyHours: number | null;
}

const EMPTY_DAY: DayInput = { kind: "work", start: "", end: "", lunch: null, legacyHours: null };

const lunchOf = (day: DayInput, defaultLunch: number) => day.lunch ?? defaultLunch;

/** Часы дня: больничный -> 0, диапазон -> расчёт с обедом, оба поля пустых -> 0 (или старые часы из БД),
 * заполнена только половина диапазона -> null (ошибка). */
function hoursOf(day: DayInput, defaultLunch: number): number | null {
  if (day.kind === "sick") return 0;
  if (day.start && day.end) return hoursFromRange(day.start, day.end, lunchOf(day, defaultLunch));
  if (!day.start && !day.end) return day.legacyHours ?? 0;
  return null;
}

interface EntryBody {
  date: string;
  kind?: DayKind;
  startTime?: string;
  endTime?: string;
  lunchMin?: number;
  hours?: number;
}

/** Тело записи для PUT: диапазон + обед — основной формат, старые записи сохраняют «просто часы». */
function entryOf(date: string, day: DayInput, defaultLunch: number): EntryBody {
  if (day.kind === "sick") return { date, kind: "sick" };
  if (day.start && day.end) {
    return { date, kind: "work", startTime: day.start, endTime: day.end, lunchMin: lunchOf(day, defaultLunch) };
  }
  if (!day.start && !day.end && (day.legacyHours ?? 0) > 0) {
    return { date, kind: "work", hours: day.legacyHours ?? 0 };
  }
  return { date };
}

export function WeekTab({ user }: WeekTabProps) {
  const { toast } = useToast();
  const defaultLunch = user.defaultLunchMin;
  const norm = user.resolvedNorm;
  const [offset, setOffset] = useState(0);
  const [values, setValues] = useState<Record<string, DayInput>>({});
  const [savedValues, setSavedValues] = useState<Record<string, DayInput>>({});
  const [loadedWeek, setLoadedWeek] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  const monday = useMemo(
    // текущая неделя — по часовому поясу сотрудника (в браузере)
    () => addDays(startOfWeek(toISODate(new Date())), offset * 7),
    [offset],
  );
  const days = useMemo(() => weekDates(monday), [monday]);
  const loaded = loadedWeek === monday;
  const today = toISODate(new Date());

  // При смене недели выбираем «сегодня» (если оно в этой неделе), иначе понедельник.
  useEffect(() => {
    setSelected(days.includes(today) ? today : monday);
  }, [monday]);

  useEffect(() => {
    let cancelled = false;
    api<{ entries: DayEntryDto[] }>(`/api/hours?from=${monday}&to=${addDays(monday, 6)}`)
      .then(({ entries }) => {
        if (cancelled) return;
        const next: Record<string, DayInput> = {};
        for (const d of days) next[d] = EMPTY_DAY;
        for (const e of entries) {
          const hasRange = Boolean(e.startTime && e.endTime);
          next[e.date] =
            e.kind === "sick"
              ? { kind: "sick", start: "", end: "", lunch: null, legacyHours: null }
              : {
                  kind: "work",
                  start: e.startTime ?? "",
                  end: e.endTime ?? "",
                  lunch: hasRange ? e.lunchMin : null,
                  legacyHours: hasRange ? null : e.hours,
                };
        }
        setValues(next);
        setSavedValues(next);
        setLoadedWeek(monday);
      })
      .catch((e: Error) => {
        if (cancelled) return;
        toast({ title: "Не удалось загрузить часы", description: e.message, variant: "destructive" });
        setValues((prev) => {
          const next = { ...prev };
          for (const d of days) if (next[d] === undefined) next[d] = EMPTY_DAY;
          return next;
        });
        setLoadedWeek(monday);
      });
    return () => {
      cancelled = true;
    };
  }, [monday, days, toast]);

  const parsed = useMemo(() => {
    const map: Record<string, number | null> = {};
    for (const d of days) map[d] = hoursOf(values[d] ?? EMPTY_DAY, defaultLunch);
    return map;
  }, [values, days, defaultLunch]);

  const allValid = days.every((d) => parsed[d] !== null);
  const total = sumHours(days.map((d) => ({ hours: parsed[d] ?? 0 })));
  // больничный в будни закрывает свой день нормы
  const sickWeekdays = days.filter((d) => values[d]?.kind === "sick" && isWeekday(d)).length;
  const credit = sickWeekdays * dailyNorm(norm);
  const covered = total + credit;
  const status = normStatus(covered, norm);
  const balance = covered - norm;
  const progress = norm > 0 ? Math.min(1, covered / norm) : covered > 0 ? 1 : 0;

  const dirty = days.some(
    (d) =>
      JSON.stringify(entryOf(d, values[d] ?? EMPTY_DAY, defaultLunch)) !==
      JSON.stringify(entryOf(d, savedValues[d] ?? EMPTY_DAY, defaultLunch)),
  );

  function patchSelected(patch: Partial<DayInput>) {
    if (!selected) return;
    setValues((prev) => ({ ...prev, [selected]: { ...(prev[selected] ?? EMPTY_DAY), ...patch } }));
  }

  function setKind(kind: DayKind) {
    haptic("select");
    patchSelected({ kind });
  }

  function setLunch(minutes: number) {
    haptic("select");
    patchSelected({ lunch: minutes });
  }

  function clearSelected() {
    if (!selected) return;
    // legacyHours тоже сбрасываем: после очистки день сохранится как «без работы»
    setValues((prev) => ({ ...prev, [selected]: EMPTY_DAY }));
  }

  async function save() {
    if (!allValid) {
      toast({
        title: "Проверьте диапазоны времени",
        description: `Каждый день должен давать от 0.5 до ${MAX_DAY_HOURS} ч (с учётом обеда) или быть пустым`,
        variant: "destructive",
      });
      return;
    }
    setSaving(true);
    try {
      await api("/api/hours", {
        method: "PUT",
        body: JSON.stringify({
          from: monday,
          to: addDays(monday, 6),
          entries: days.map((d) => entryOf(d, values[d] ?? EMPTY_DAY, defaultLunch)),
        }),
      });
      setSavedValues({ ...values });
      haptic("success");
      toast({ title: "Сохранено", description: `Часы на ${formatWeekRange(monday)} сохранены` });
    } catch (e) {
      haptic("error");
      toast({ title: "Не удалось сохранить", description: (e as Error).message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  const sel = selected ? (values[selected] ?? EMPTY_DAY) : EMPTY_DAY;
  const selLunch = lunchOf(sel, defaultLunch);
  const selParsed = selected ? parsed[selected] : null;
  const selInvalid = Boolean(selected) && selParsed === null;
  const selCalc = sel.kind === "work" && sel.start && sel.end ? calcDay(sel.start, sel.end, selLunch) : null;
  const selEmpty = sel.kind === "work" && !sel.start && !sel.end && !sel.legacyHours;
  const lunchOptions = Array.from(new Set<number>([...LUNCH_PRESETS, defaultLunch, selLunch])).sort((a, b) => a - b);

  return (
    <div className="space-y-3">
      <Card>
        <CardContent className="p-4">
          <WeekNav
            label={formatWeekRange(monday)}
            onPrev={() => setOffset((o) => o - 1)}
            onNext={() => setOffset((o) => o + 1)}
            onToday={() => setOffset(0)}
            showToday={offset !== 0}
          />

          {!loaded ? (
            <>
              <div className="mt-4 grid grid-cols-7 gap-1.5">
                {days.map((d) => (
                  <Skeleton key={d} className="aspect-[4/5] rounded-xl" />
                ))}
              </div>
              <Skeleton className="mt-3 h-44 w-full rounded-xl" />
            </>
          ) : (
            <>
              {/* Неделя: 7 плиток; день с часами — синий, больничный — фиолетовый */}
              <div className="mt-4 grid grid-cols-7 gap-1.5">
                {days.map((d, i) => {
                  const value = parsed[d];
                  const day = values[d] ?? EMPTY_DAY;
                  const isSick = day.kind === "sick";
                  const filled = !isSick && (value ?? 0) > 0;
                  const invalid = value === null;
                  const isSelected = selected === d;
                  const isToday = d === today;
                  const range = formatTimeRange(day.start, day.end);
                  const label = invalid
                    ? "ошибка ввода"
                    : isSick
                      ? "больничный"
                      : filled
                        ? range
                          ? `${formatHours(value)} ч (${range})`
                          : `${formatHours(value)} ч`
                        : "не отмечено";
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => {
                        haptic("select");
                        setSelected(d);
                      }}
                      aria-pressed={isSelected}
                      aria-label={`${formatDayShort(d)}: ${label}`}
                      className={cn(
                        "relative flex aspect-[4/5] flex-col items-center justify-center gap-0.5 rounded-xl border text-center transition-colors",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card",
                        filled
                          ? "border-transparent bg-primary text-primary-foreground"
                          : isSick
                            ? "border-violet-500/30 bg-violet-500/15 text-violet-700 dark:text-violet-300"
                            : "border-border bg-secondary/60 text-secondary-foreground hover:bg-secondary",
                        isSelected && !invalid && "ring-2 ring-ring ring-offset-2 ring-offset-card",
                        invalid && "ring-2 ring-destructive ring-offset-2 ring-offset-card",
                      )}
                    >
                      <span
                        className={cn(
                          "text-[11px] font-medium leading-none",
                          filled ? "text-primary-foreground/75" : "text-muted-foreground",
                          isSick && "text-violet-700/80 dark:text-violet-300/80",
                        )}
                      >
                        {DAY_LABELS[i]}
                      </span>
                      <span className="text-base font-semibold leading-tight tabular-nums">{Number(d.slice(8, 10))}</span>
                      <span
                        className={cn(
                          "text-[11px] font-semibold leading-none tabular-nums",
                          !filled && !isSick && "text-muted-foreground/70",
                        )}
                      >
                        {invalid ? "!" : isSick ? "Б" : filled ? formatHours(value) : "—"}
                      </span>
                      {isToday && (
                        <span
                          aria-hidden
                          className={cn(
                            "absolute bottom-1 left-1/2 size-1 -translate-x-1/2 rounded-full",
                            filled ? "bg-primary-foreground" : isSick ? "bg-violet-500" : "bg-primary",
                          )}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Ввод выбранного дня: тип дня, диапазон времени и обед */}
              <div className="mt-3 rounded-xl border bg-muted/40 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">
                    {selected ? formatDayShort(selected) : "—"}
                    {selParsed !== null && selParsed > 0 && (
                      <span className="ml-2 font-normal text-muted-foreground tabular-nums">
                        {formatHours(selParsed)} ч
                      </span>
                    )}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 shrink-0 px-2 text-xs text-muted-foreground"
                    onClick={clearSelected}
                    disabled={!selected || (selEmpty && sel.lunch === null)}
                    aria-label="Очистить день"
                  >
                    <X className="size-3.5" />
                    Очистить
                  </Button>
                </div>

                <div
                  role="group"
                  aria-label="Тип дня"
                  className="mt-2 grid grid-cols-2 gap-1 rounded-xl bg-secondary p-1"
                >
                  {(["work", "sick"] as const).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      aria-pressed={sel.kind === kind}
                      disabled={!selected}
                      onClick={() => setKind(kind)}
                      className={cn(
                        "h-8 rounded-lg px-3 text-sm font-medium transition-colors",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        sel.kind === kind
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {kind === "work" ? "Работа" : "Больничный"}
                    </button>
                  ))}
                </div>

                {sel.kind === "sick" ? (
                  <p className="mt-3 text-sm text-muted-foreground">
                    {selected && isWeekday(selected)
                      ? `Больничный закрывает день нормы: ${formatHours(dailyNorm(norm))} ч.`
                      : "В выходной больничный в норму не засчитывается."}
                  </p>
                ) : (
                  <>
                    <div className="mt-3 flex items-end gap-2">
                      <label className="min-w-0 flex-1">
                        <span className="mb-1 block text-xs text-muted-foreground">Начало</span>
                        <Input
                          type="time"
                          className="h-11 text-center tabular-nums"
                          value={sel.start}
                          onChange={(e) => patchSelected({ start: e.target.value })}
                          disabled={!selected}
                          aria-label={selected ? `Начало работы, ${formatDayShort(selected)}` : "Начало работы"}
                        />
                      </label>
                      <span aria-hidden className="pb-2.5 text-muted-foreground">
                        –
                      </span>
                      <label className="min-w-0 flex-1">
                        <span className="mb-1 block text-xs text-muted-foreground">Конец</span>
                        <Input
                          type="time"
                          className="h-11 text-center tabular-nums"
                          value={sel.end}
                          onChange={(e) => patchSelected({ end: e.target.value })}
                          disabled={!selected}
                          aria-label={selected ? `Конец работы, ${formatDayShort(selected)}` : "Конец работы"}
                        />
                      </label>
                    </div>

                    <div className="mt-3">
                      <span className="mb-1.5 block text-xs text-muted-foreground">Обед</span>
                      <div role="group" aria-label="Обед" className="flex flex-wrap gap-1.5">
                        {lunchOptions.map((minutes) => (
                          <button
                            key={minutes}
                            type="button"
                            aria-pressed={selLunch === minutes}
                            disabled={!selected}
                            onClick={() => setLunch(minutes)}
                            className={cn(
                              "h-8 rounded-full border px-3 text-sm tabular-nums transition-colors",
                              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              selLunch === minutes
                                ? "border-transparent bg-primary text-primary-foreground"
                                : "border-border bg-card text-foreground hover:bg-accent",
                            )}
                          >
                            {minutes === 0 ? "Без обеда" : `${minutes} мин`}
                          </button>
                        ))}
                      </div>
                    </div>

                    {selInvalid ? (
                      <p className="mt-3 text-xs text-destructive">
                        Диапазон за вычетом обеда должен давать от 0.5 до {MAX_DAY_HOURS} ч (ночная смена — через
                        00:00). Пустые поля — день без работы.
                      </p>
                    ) : selCalc ? (
                      <p className="mt-3 text-xs text-muted-foreground tabular-nums">
                        {selCalc.lunchMin > 0
                          ? `${formatHours(selCalc.grossHours)} ч − ${selCalc.lunchMin} мин обеда = ${formatHours(selCalc.hours)} ч`
                          : selLunch > 0
                            ? `Обед не вычитается: день короче ${LUNCH_MIN_DAY_HOURS} часов.`
                            : `${formatHours(selCalc.hours)} ч`}
                      </p>
                    ) : (
                      <p className="mt-3 text-xs text-muted-foreground">
                        Например, 09:00–18:00. Обед вычитается из дней от {LUNCH_MIN_DAY_HOURS} часов.
                      </p>
                    )}
                  </>
                )}
              </div>
            </>
          )}

          {/* Итог недели, баланс по норме и сохранение */}
          <div className="mt-4 border-t pt-4">
            <div className="flex items-end justify-between gap-3">
              <div>
                <div className="text-xs text-muted-foreground">Итого за неделю</div>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-2xl font-semibold tabular-nums">{formatHours(total)}</span>
                  <span className="text-sm text-muted-foreground tabular-nums">ч из {formatHours(norm)}</span>
                </div>
              </div>
              <span
                className={cn(
                  "rounded-full px-2.5 py-1 text-xs font-medium tabular-nums",
                  status === "ok"
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    : status === "under"
                      ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      : "bg-secondary text-muted-foreground",
                )}
              >
                {status === "empty"
                  ? `норма ${formatHours(norm)} ч`
                  : balance > 0.004
                    ? `+${formatHours(balance)} ч к норме`
                    : balance < -0.004
                      ? `осталось ${formatHours(-balance)} ч`
                      : "норма выполнена"}
              </span>
            </div>

            <div
              className="mt-3 h-1.5 overflow-hidden rounded-full bg-secondary"
              role="progressbar"
              aria-label="Выполнение недельной нормы"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress * 100)}
            >
              <div
                className={cn(
                  "h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none",
                  status === "ok" ? "bg-emerald-500" : "bg-primary",
                )}
                style={{ width: `${progress * 100}%` }}
              />
            </div>

            {credit > 0 && (
              <p className="mt-2 text-xs text-muted-foreground tabular-nums">
                Больничные закрывают {formatHours(credit)} ч нормы.
              </p>
            )}
            {!allValid && loaded && (
              <p className="mt-2 text-xs text-destructive">Исправьте дни, отмеченные «!»: диапазон времени некорректен.</p>
            )}

            <Button
              onClick={save}
              disabled={!loaded || !dirty || saving || !allValid}
              className="mt-4 h-11 w-full rounded-xl text-[15px]"
            >
              {saving ? (
                "Сохраняю…"
              ) : loaded && !dirty ? (
                <>
                  <Check className="size-4" />
                  Сохранено
                </>
              ) : (
                <>
                  <Save className="size-4" />
                  Сохранить
                </>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>
      <p className="px-1 text-xs text-muted-foreground">
        Синий — день с часами, фиолетовый — больничный. Коллеги видят ваши часы только для чтения.
      </p>
    </div>
  );
}
