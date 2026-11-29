// Типы, общие для сервера и клиента (без прisma-импортов).

/** Тип дня: рабочий или больничный (больничный засчитывается в норму). */
export type DayKind = "work" | "sick";

export interface PublicUser {
  id: string;
  name: string;
  username: string | null;
  position: string | null;
  rate: number;
  weeklyNorm: number | null;
  resolvedNorm: number;
  defaultLunchMin: number; // обед по умолчанию, мин
  isAdmin: boolean;
  archived: boolean;
}

export interface MeResponse {
  user: PublicUser;
  isDemo: boolean;
}

export interface TeamMember extends PublicUser {
  weekTotal: number; // отработано за неделю, ч (без больничных)
  weekSickDays: number; // больничных будней за неделю
  weekCredit: number; // сколько часов нормы закрыто больничными
}

export interface HistoryDay {
  date: string;
  dayLabel: string;
  hours: number;
  startTime: string | null; // "HH:MM"; null — старая запись «просто часы»
  endTime: string | null;
  kind: DayKind;
  lunchMin: number;
}

export interface HistoryUser extends PublicUser {
  total: number; // отработано за месяц, ч
  workDays: number;
  sickDays: number;
  credit: number; // часы нормы, закрытые больничными (до даты баланса)
  expected: number; // норма к дате баланса, ч
  balance: number; // переработка (+) / недоработка (−), ч
  cutoff: string | null; // последний день, учтённый в балансе (YYYY-MM-DD)
  days: HistoryDay[];
}

/** Запись дня из GET /api/hours (и для своей недели, и для чужой в «Команде»). */
export interface DayEntryDto {
  date: string;
  hours: number;
  startTime: string | null;
  endTime: string | null;
  kind: DayKind;
  lunchMin: number;
}
