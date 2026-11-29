"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { haptic } from "@/hooks/use-telegram";

interface WeekNavProps {
  label: string;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  showToday: boolean;
  todayLabel?: string;
}

/** Навигация «← период →»; ссылка возврата к текущему периоду появляется под подписью. */
export function WeekNav({ label, onPrev, onNext, onToday, showToday, todayLabel = "Текущая" }: WeekNavProps) {
  const step = (fn: () => void) => () => {
    haptic("select");
    fn();
  };
  return (
    <div className="flex min-h-10 items-center gap-2">
      <Button
        variant="secondary"
        size="icon"
        className="size-10 shrink-0 rounded-xl shadow-none"
        onClick={step(onPrev)}
        aria-label="Предыдущий период"
      >
        <ChevronLeft className="size-5" />
      </Button>
      <div className="min-w-0 flex-1 text-center">
        <div className="truncate text-[15px] font-semibold tabular-nums" aria-live="polite">
          {label}
        </div>
        {showToday && (
          <button
            type="button"
            onClick={step(onToday)}
            className="text-xs font-medium text-brand underline-offset-2 hover:underline focus-visible:underline"
          >
            {todayLabel}
          </button>
        )}
      </div>
      <Button
        variant="secondary"
        size="icon"
        className="size-10 shrink-0 rounded-xl shadow-none"
        onClick={step(onNext)}
        aria-label="Следующий период"
      >
        <ChevronRight className="size-5" />
      </Button>
    </div>
  );
}
