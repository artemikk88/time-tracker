"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarDays, History, RefreshCw, User, Users } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { HistoryTab } from "@/components/app/history-tab";
import { ProfileTab } from "@/components/app/profile-tab";
import { TeamTab } from "@/components/app/team-tab";
import { WeekTab } from "@/components/app/week-tab";
import { haptic, useTelegramTheme } from "@/hooks/use-telegram";
import { api } from "@/lib/api-client";
import type { MeResponse } from "@/lib/types";

const NAV = [
  { value: "week", label: "Неделя", Icon: CalendarDays },
  { value: "team", label: "Команда", Icon: Users },
  { value: "history", label: "История", Icon: History },
  { value: "profile", label: "Профиль", Icon: User },
] as const;

export default function Home() {
  useTelegramTheme();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    setRetrying(true);
    try {
      setMe(await api<MeResponse>("/api/me"));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRetrying(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const initial = me?.user.name.trim().charAt(0).toUpperCase() || "";

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      {/* Название приложения уже есть в шапке Telegram — здесь только человек, чьи часы открыты */}
      <div className="mx-auto w-full max-w-lg flex-1 px-4 pb-28 pt-4">
        <header className="flex items-center gap-3 pb-4">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-semibold text-brand">
            {initial || <User className="size-5" />}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-semibold leading-tight">{me ? me.user.name : "Загрузка…"}</h1>
            <p className="truncate text-xs text-muted-foreground">{me?.user.position ?? "Учёт рабочих часов"}</p>
          </div>
          {me?.isDemo && (
            <Badge variant="outline" className="shrink-0">
              демо-режим
            </Badge>
          )}
        </header>

        {error ? (
          <Alert variant="destructive">
            <AlertTitle>Не удалось загрузить профиль</AlertTitle>
            <AlertDescription className="flex flex-col gap-3">
              <span>{error}</span>
              <Button variant="outline" size="sm" className="w-fit" onClick={load} disabled={retrying}>
                <RefreshCw className="size-4" />
                {retrying ? "Пробую…" : "Повторить"}
              </Button>
            </AlertDescription>
          </Alert>
        ) : !me ? (
          <div className="space-y-3">
            <Skeleton className="h-12 w-full rounded-2xl" />
            <Skeleton className="h-72 w-full rounded-2xl" />
          </div>
        ) : (
          <Tabs defaultValue="week" className="w-full">
            <TabsContent value="week">
              <WeekTab user={me.user} />
            </TabsContent>
            <TabsContent value="team">
              <TeamTab user={me.user} />
            </TabsContent>
            <TabsContent value="history">
              <HistoryTab />
            </TabsContent>
            <TabsContent value="profile">
              <ProfileTab
                user={me.user}
                isDemo={me.isDemo}
                onUpdated={(u) => setMe((prev) => (prev ? { ...prev, user: u } : prev))}
              />
            </TabsContent>

            {/* Нижняя навигация: до неё достаёт большой палец, активный раздел залит */}
            <nav
              aria-label="Разделы"
              className="fixed inset-x-0 bottom-0 z-20 border-t bg-card/90 pb-[env(safe-area-inset-bottom)] backdrop-blur"
            >
              <TabsList className="mx-auto grid h-16 w-full max-w-lg grid-cols-4 gap-1 rounded-none bg-transparent p-1.5">
                {NAV.map(({ value, label, Icon }) => (
                  <TabsTrigger
                    key={value}
                    value={value}
                    onClick={() => haptic("select")}
                    className="h-full flex-col gap-1 rounded-xl px-1 text-[11px] font-medium leading-none text-muted-foreground shadow-none data-[state=active]:bg-accent data-[state=active]:text-brand data-[state=active]:shadow-none dark:text-muted-foreground dark:data-[state=active]:border-transparent dark:data-[state=active]:bg-accent dark:data-[state=active]:text-brand"
                  >
                    <Icon className="size-5" />
                    {label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </nav>
          </Tabs>
        )}
      </div>
    </div>
  );
}
