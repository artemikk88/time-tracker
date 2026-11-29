"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { WeekNav } from "@/components/app/week-nav";
import { haptic, openDownload } from "@/hooks/use-telegram";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { formatMonth, shiftMonth, toISODate } from "@/lib/dates";
import { calcDay, formatBalance, formatHours, formatTimeRange } from "@/lib/hours";
import type { HistoryUser } from "@/lib/types";

/** Цвет баланса: плюс — зелёный, минус — янтарный, ноль — нейтральный. */
function balanceClass(balance: number): string {
  if (balance > 0.004) return "text-emerald-600 dark:text-emerald-400";
  if (balance < -0.004) return "text-amber-600 dark:text-amber-400";
  return "text-muted-foreground";
}

/** "2026-11-27" -> "27.11" */
const shortDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;

export function HistoryTab() {
  const { toast } = useToast();
  const today = toISODate(new Date());
  const currentMonth = today.slice(0, 7);
  const [month, setMonth] = useState(currentMonth);
  const [users, setUsers] = useState<HistoryUser[]>([]);
  const [loadedMonth, setLoadedMonth] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const loaded = loadedMonth === month;

  useEffect(() => {
    let cancelled = false;
    api<{ users: HistoryUser[] }>(`/api/history?month=${month}&today=${today}`)
      .then((data) => {
        if (cancelled) return;
        setUsers(data.users);
        setLoadedMonth(month);
      })
      .catch((e: Error) => {
        if (cancelled) return;
        toast({ title: "Не удалось загрузить историю", description: e.message, variant: "destructive" });
        setLoadedMonth(month);
      });
    return () => {
      cancelled = true;
    };
  }, [month, today, toast]);

  async function exportMonth() {
    setExporting(true);
    try {
      const { url, fileName } = await api<{ url: string; fileName: string }>("/api/export/link", {
        method: "POST",
        body: JSON.stringify({ month, today }),
      });
      openDownload(url, fileName);
    } catch (e) {
      haptic("error");
      toast({ title: "Не удалось подготовить файл", description: (e as Error).message, variant: "destructive" });
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-3">
      <Card>
        <CardContent className="p-4">
          <WeekNav
            label={formatMonth(month)}
            onPrev={() => setMonth((m) => shiftMonth(m, -1))}
            onNext={() => setMonth((m) => shiftMonth(m, 1))}
            onToday={() => setMonth(currentMonth)}
            showToday={month !== currentMonth}
            todayLabel="Текущий месяц"
          />

          <div className="mt-2 divide-y">
            {!loaded ? (
              Array.from({ length: 3 }, (_, i) => (
                <div key={i} className="flex items-center gap-3 py-3.5">
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="ml-auto h-4 w-14" />
                </div>
              ))
            ) : users.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">Нет данных за этот месяц</p>
            ) : (
              users.map((u) => {
                const expanded = expandedId === u.id;
                const showBalance = u.cutoff !== null;
                return (
                  <div key={u.id} className="py-1">
                    <button
                      type="button"
                      className="w-full rounded-xl py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => {
                        haptic("select");
                        setExpandedId((id) => (id === u.id ? null : u.id));
                      }}
                      aria-expanded={expanded}
                    >
                      <div className="flex items-center gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium">{u.name}</div>
                          <div className="truncate text-xs text-muted-foreground">
                            {u.position ?? "Должность не указана"}
                          </div>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <div className="text-sm font-semibold">{formatHours(u.total)} ч</div>
                          {showBalance && (
                            <div className={cn("text-xs font-medium", balanceClass(u.balance))}>
                              баланс {formatBalance(u.balance)} ч
                            </div>
                          )}
                        </div>
                        <ChevronDown
                          className={cn(
                            "size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
                            expanded && "rotate-180",
                          )}
                        />
                      </div>
                    </button>

                    {expanded && (
                      <div className="mb-1 rounded-xl bg-muted/50 p-3">
                        <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                          <Stat label="Отработано" value={`${formatHours(u.total)} ч`} />
                          <Stat label="Норма к дате" value={showBalance ? `${formatHours(u.expected)} ч` : "—"} />
                          <Stat
                            label="Баланс"
                            value={showBalance ? `${formatBalance(u.balance)} ч` : "—"}
                            className={showBalance ? balanceClass(u.balance) : undefined}
                          />
                        </div>
                        <p className="mt-2 text-center text-xs text-muted-foreground">
                          {u.workDays} раб. дн.
                          {u.sickDays > 0 ? ` · ${u.sickDays} бол.` : ""}
                          {u.credit > 0 ? ` · больничные закрыли ${formatHours(u.credit)} ч нормы` : ""}
                        </p>
                        {u.cutoff && (
                          <p className="mt-0.5 text-center text-xs text-muted-foreground">
                            Баланс на {shortDate(u.cutoff)}: учтены будни до этой даты.
                          </p>
                        )}

                        {u.days.length === 0 ? (
                          <p className="pt-3 text-center text-xs text-muted-foreground">Часов за месяц нет</p>
                        ) : (
                          <div className="mt-3 space-y-1 border-t pt-3 tabular-nums">
                            {u.days.map((d) => {
                              const range = formatTimeRange(d.startTime, d.endTime);
                              // обед показываем, только если он реально вычтен (день от 8 часов)
                              const lunch = range
                                ? (calcDay(d.startTime ?? "", d.endTime ?? "", d.lunchMin)?.lunchMin ?? 0)
                                : 0;
                              return (
                                <div key={d.date} className="flex justify-between gap-2 text-sm">
                                  <span className="text-muted-foreground">{d.dayLabel}</span>
                                  {d.kind === "sick" ? (
                                    <span className="font-medium text-violet-700 dark:text-violet-300">Больничный</span>
                                  ) : (
                                    <span className="text-right font-medium">
                                      {range && <span className="font-normal text-muted-foreground">{range} · </span>}
                                      {formatHours(d.hours)} ч
                                      {lunch > 0 && (
                                        <span className="font-normal text-muted-foreground"> · обед {lunch} мин</span>
                                      )}
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <Button
            variant="secondary"
            className="mt-3 h-11 w-full rounded-xl text-[15px] shadow-none"
            onClick={exportMonth}
            disabled={exporting || !loaded}
          >
            <Download className="size-4" />
            {exporting ? "Готовлю файл…" : "Скачать табель в xlsx"}
          </Button>
        </CardContent>
      </Card>
      <p className="px-1 text-xs text-muted-foreground">
        В файле: табель по дням и список записей с диапазонами и обедом за {formatMonth(month).toLowerCase()}.
      </p>
    </div>
  );
}

function Stat({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("text-sm font-semibold", className)}>{value}</div>
    </div>
  );
}
