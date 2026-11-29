"use client";

import { useCallback, useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api-client";
import { toISODate } from "@/lib/dates";
import { MAX_LUNCH_MIN, MAX_RATE, MIN_RATE, formatHours, resolveWeeklyNorm } from "@/lib/hours";
import { haptic } from "@/hooks/use-telegram";
import { cn } from "@/lib/utils";
import type { PublicUser, TeamMember } from "@/lib/types";

interface ProfileTabProps {
  user: PublicUser;
  isDemo: boolean;
  onUpdated: (user: PublicUser) => void;
}

const RATE_CHOICES = ["0.25", "0.5", "0.75", "1"];
const LUNCH_CHOICES = [0, 30, 45, 60, 90];

export function ProfileTab({ user, isDemo, onUpdated }: ProfileTabProps) {
  const { toast } = useToast();
  const [position, setPosition] = useState(user.position ?? "");
  const [rateChoice, setRateChoice] = useState(() => rateToChoice(user.rate));
  const [customRate, setCustomRate] = useState(String(user.rate));
  const [normOverride, setNormOverride] = useState(user.weeklyNorm != null);
  const [normValue, setNormValue] = useState(
    user.weeklyNorm != null ? formatHours(user.weeklyNorm) : formatHours(user.resolvedNorm),
  );
  const [lunch, setLunch] = useState(String(user.defaultLunchMin));
  const [saving, setSaving] = useState(false);

  const [archived, setArchived] = useState<TeamMember[] | null>(null);

  const loadArchived = useCallback(() => {
    if (!user.isAdmin) return;
    api<{ users: TeamMember[] }>(`/api/team?archived=1&week=${toISODate(new Date())}`)
      .then((data) => setArchived(data.users))
      .catch(() => setArchived([]));
  }, [user.isAdmin]);

  useEffect(() => {
    loadArchived();
  }, [loadArchived]);

  function rateToChoiceEdit(value: string) {
    setRateChoice(rateToChoice(value));
    setCustomRate(value);
  }

  function normPreview(): string {
    const rate = currentRate();
    if (rate === null) return "—";
    const override = normOverride ? Number(normValue.replace(",", ".")) : null;
    if (normOverride && (!Number.isFinite(override) || (override ?? 0) < 0 || (override ?? 0) > 80)) return "—";
    return formatHours(resolveWeeklyNorm(rate, override));
  }

  function currentRate(): number | null {
    if (rateChoice !== "custom") return Number(rateChoice);
    const n = Number(customRate.replace(",", "."));
    if (!Number.isFinite(n) || n < MIN_RATE || n > MAX_RATE) return null;
    return n;
  }

  async function save() {
    const rate = currentRate();
    if (rate === null) {
      toast({
        title: "Проверьте ставку",
        description: `От ${MIN_RATE} до ${MAX_RATE}`,
        variant: "destructive",
      });
      return;
    }
    let weeklyNorm: number | null = null;
    if (normOverride) {
      const n = Number(normValue.replace(",", "."));
      if (!Number.isFinite(n) || n < 0 || n > 80) {
        toast({ title: "Проверьте норму", description: "От 0 до 80 ч в неделю", variant: "destructive" });
        return;
      }
      weeklyNorm = n;
    }
    const defaultLunchMin = Number(lunch);
    if (lunch === "" || !Number.isInteger(defaultLunchMin) || defaultLunchMin < 0 || defaultLunchMin > MAX_LUNCH_MIN) {
      toast({ title: "Проверьте обед", description: `От 0 до ${MAX_LUNCH_MIN} минут`, variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const resp = await api<{ user: PublicUser }>("/api/me", {
        method: "PATCH",
        body: JSON.stringify({ position: position.trim(), rate, weeklyNorm, defaultLunchMin }),
      });
      onUpdated(resp.user);
      haptic("success");
      toast({ title: "Профиль сохранён" });
    } catch (e) {
      haptic("error");
      toast({ title: "Не удалось сохранить", description: (e as Error).message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  async function restore(member: TeamMember) {
    try {
      await api("/api/admin/archive", {
        method: "POST",
        body: JSON.stringify({ userId: member.id, archived: false }),
      });
      toast({ title: "Профиль возвращён", description: member.name });
      loadArchived();
    } catch (e) {
      toast({ title: "Ошибка", description: (e as Error).message, variant: "destructive" });
    }
  }

  return (
    <div className="space-y-3">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-3 text-base">
            <span className="flex size-10 items-center justify-center rounded-full bg-accent text-sm font-semibold text-brand">
              {user.name.trim().charAt(0).toUpperCase() || "?"}
            </span>
            <span className="min-w-0">
              <span className="block truncate">{user.name}</span>
              {user.username && (
                <span className="block truncate text-xs font-normal text-muted-foreground">@{user.username}</span>
              )}
            </span>
            {isDemo && <Badge variant="outline" className="ml-auto shrink-0">демо-режим</Badge>}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 p-4 pt-2">
          <div className="space-y-1.5">
            <Label htmlFor="position">Должность</Label>
            <Input
              id="position"
              value={position}
              onChange={(e) => setPosition(e.target.value)}
              placeholder="Например: Разработчик"
              maxLength={100}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rate">Ставка</Label>
            <Select value={rateChoice} onValueChange={(v) => rateToChoiceEdit(v === "custom" ? "custom" : v)}>
              <SelectTrigger id="rate" className="w-full">
                <SelectValue placeholder="Выберите ставку" />
              </SelectTrigger>
              <SelectContent>
                {RATE_CHOICES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {formatHours(Number(r))} ставки
                  </SelectItem>
                ))}
                <SelectItem value="custom">Своя ставка…</SelectItem>
              </SelectContent>
            </Select>
            {rateChoice === "custom" && (
              <Input
                className="mt-2"
                type="number"
                inputMode="decimal"
                step="0.05"
                min={MIN_RATE}
                max={MAX_RATE}
                value={customRate}
                onChange={(e) => setCustomRate(e.target.value.replace(/[^\d.,]/g, "").replace(",", "."))}
                placeholder="Например: 0.3"
                aria-label="Своя ставка"
              />
            )}
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <Label htmlFor="norm-override">Своя недельная норма</Label>
              <p className="text-xs text-muted-foreground">По умолчанию: ставка × 40 ч</p>
            </div>
            <Switch
              id="norm-override"
              checked={normOverride}
              onCheckedChange={setNormOverride}
              aria-label="Своя недельная норма"
            />
          </div>
          {normOverride && (
            <div className="space-y-1.5">
              <Input
                type="number"
                inputMode="decimal"
                step="1"
                min={0}
                max={80}
                value={normValue}
                onChange={(e) => setNormValue(e.target.value.replace(/[^\d.,]/g, "").replace(",", "."))}
                aria-label="Норма часов в неделю"
              />
              {Number(normValue.replace(",", ".")) < 0 || Number(normValue.replace(",", ".")) > 80 ? (
                <p className="text-xs text-destructive">От 0 до 80 ч</p>
              ) : null}
            </div>
          )}
          <p className="text-sm text-muted-foreground tabular-nums">
            Норма в неделю: <span className="font-medium text-foreground">{normPreview()} ч</span>
          </p>

          <div className="space-y-2">
            <div>
              <Label htmlFor="lunch">Обед по умолчанию</Label>
              <p className="text-xs text-muted-foreground">
                Подставляется в новые дни и вычитается, если день длится 8 часов и больше.
              </p>
            </div>
            <div role="group" aria-label="Обед по умолчанию" className="flex flex-wrap gap-1.5">
              {LUNCH_CHOICES.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={lunch === String(m)}
                  onClick={() => {
                    haptic("select");
                    setLunch(String(m));
                  }}
                  className={cn(
                    "h-8 rounded-full border px-3 text-sm tabular-nums transition-colors",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    lunch === String(m)
                      ? "border-transparent bg-primary text-primary-foreground"
                      : "border-border bg-card text-foreground hover:bg-accent",
                  )}
                >
                  {m === 0 ? "Без обеда" : `${m} мин`}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <Input
                id="lunch"
                type="number"
                inputMode="numeric"
                min={0}
                max={MAX_LUNCH_MIN}
                step={5}
                value={lunch}
                onChange={(e) => setLunch(e.target.value.replace(/\D/g, ""))}
                className="w-24 tabular-nums"
              />
              <span className="text-sm text-muted-foreground">мин</span>
            </div>
          </div>

          <Button onClick={save} disabled={saving} className="h-11 w-full rounded-xl text-[15px]">
            {saving ? "Сохраняю…" : "Сохранить профиль"}
          </Button>
        </CardContent>
      </Card>

      {user.isAdmin && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Администрирование</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 p-4 pt-2">
            <div className="space-y-2">
              <div className="text-sm font-medium">Заархивированные профили</div>
              {archived === null ? (
                <p className="text-xs text-muted-foreground">Загрузка…</p>
              ) : archived.length === 0 ? (
                <p className="text-xs text-muted-foreground">Нет заархивированных профилей</p>
              ) : (
                <div className="divide-y">
                  {archived.map((m) => (
                    <div key={m.id} className="flex items-center justify-between gap-2 py-2">
                      <span className="min-w-0 truncate text-sm">{m.name}</span>
                      <Button variant="ghost" size="sm" className="h-8 shrink-0" onClick={() => restore(m)}>
                        <RotateCcw className="mr-1 h-3.5 w-3.5" />
                        Вернуть
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Как это работает</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 p-4 pt-2 text-sm text-muted-foreground">
          <p>1. Во вкладке «Неделя» отметьте начало и конец работы по дням, при необходимости обед или больничный, и нажмите «Сохранить».</p>
          <p>2. Коллеги и начальник видят ваши часы во вкладке «Команда» — только для чтения.</p>
          <p>3. Норма считается из ставки (ставка × 40 ч); свою норму можно задать здесь. Больничный в будни закрывает день нормы.</p>
          <p>4. Во вкладке «История» виден баланс по норме за месяц и можно скачать табель в xlsx.</p>
          {isDemo && (
            <p className="rounded-md bg-amber-500/10 p-2 text-amber-700 dark:text-amber-400">
              Демо-режим: приложение открыто вне Telegram. После подключения бота профиль будет
              автоматически привязан к вашему аккаунту Telegram.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function rateToChoice(rate: number): string {
  const s = formatHours(rate);
  return RATE_CHOICES.includes(s) ? s : "custom";
}
