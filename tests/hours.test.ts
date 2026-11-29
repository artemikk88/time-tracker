import { describe, expect, it } from "vitest";
import {
  BASE_WEEK_HOURS,
  LUNCH_MIN_DAY_HOURS,
  calcDay,
  dailyNorm,
  formatBalance,
  formatTimeRange,
  hoursFromRange,
  isDayKind,
  isValidHours,
  isValidLunchMin,
  normStatus,
  resolveWeeklyNorm,
  roundToStep,
  sumHours,
} from "@/lib/hours";

describe("isValidHours", () => {
  it("пропускает корректные значения с шагом 0.5", () => {
    for (const v of [0, 0.5, 1, 7.5, 12]) {
      expect(isValidHours(v)).toBe(true);
    }
  });

  it("отклоняет всё вне диапазона или не кратно 0.5", () => {
    for (const v of [12.5, 0.25, 7.3, -1, 13, NaN, Infinity, "8", null, undefined]) {
      expect(isValidHours(v as unknown as number)).toBe(false);
    }
  });
});

describe("roundToStep", () => {
  it("округляет к ближайшим 0.5", () => {
    expect(roundToStep(7.3)).toBe(7.5);
    expect(roundToStep(7.2)).toBe(7);
    expect(roundToStep(0.26)).toBe(0.5);
    expect(roundToStep(0.24)).toBe(0);
    expect(roundToStep(12.9)).toBe(13); // дальше клампит вызывающий код
  });
});

describe("resolveWeeklyNorm", () => {
  it("норма = ставка × 40", () => {
    expect(BASE_WEEK_HOURS).toBe(40);
    expect(resolveWeeklyNorm(0.5, null)).toBe(20);
    expect(resolveWeeklyNorm(1, null)).toBe(40);
    expect(resolveWeeklyNorm(0.25, null)).toBe(10);
  });

  it("переопределение нормы имеет приоритет", () => {
    expect(resolveWeeklyNorm(0.5, 24)).toBe(24);
    expect(resolveWeeklyNorm(1, 0)).toBe(0);
  });
});

describe("normStatus", () => {
  it("зелёный при норме и больше, жёлтый — меньше, серый — пусто", () => {
    expect(normStatus(20, 20)).toBe("ok");
    expect(normStatus(22, 20)).toBe("ok");
    expect(normStatus(19.5, 20)).toBe("under");
    expect(normStatus(0, 20)).toBe("empty");
  });
});

describe("sumHours", () => {
  it("складывает часы недели", () => {
    expect(sumHours([{ hours: 8 }, { hours: 4.5 }, { hours: 0 }, { hours: 7.5 }])).toBeCloseTo(20);
  });
});

describe("hoursFromRange", () => {
  it("считает обычную смену", () => {
    expect(hoursFromRange("09:00", "17:00")).toBe(8);
    expect(hoursFromRange("9:00", "17:00")).toBe(8); // час без ведущего нуля
  });

  it("считает смену с получасом", () => {
    expect(hoursFromRange("09:00", "17:30")).toBe(8.5);
    expect(hoursFromRange("08:45", "17:15")).toBe(8.5);
  });

  it("округляет длительность до шага 0.5", () => {
    // 8 ч 10 мин -> 8
    expect(hoursFromRange("09:10", "17:20")).toBe(8);
    // 8 ч 20 мин -> 8.5
    expect(hoursFromRange("09:10", "17:30")).toBe(8.5);
  });

  it("поддерживает ночную смену через полночь", () => {
    expect(hoursFromRange("22:00", "02:00")).toBe(4);
    expect(hoursFromRange("23:30", "07:30")).toBe(8);
  });

  it("отклоняет диапазон больше 12 ч", () => {
    expect(hoursFromRange("09:00", "22:00")).toBeNull();
    // одинаковое время считается как 24 ч — тоже вне лимита
    expect(hoursFromRange("09:00", "09:00")).toBeNull();
    expect(hoursFromRange("00:00", "00:00")).toBeNull();
  });

  it("отклоняет длительность меньше 0.5 ч", () => {
    expect(hoursFromRange("09:00", "09:10")).toBeNull();
    expect(hoursFromRange("09:00", "09:14")).toBeNull();
  });

  it("отклоняет неполный или некорректный ввод", () => {
    expect(hoursFromRange("", "17:00")).toBeNull();
    expect(hoursFromRange("09:00", "")).toBeNull();
    expect(hoursFromRange("25:00", "17:00")).toBeNull();
    expect(hoursFromRange("09:60", "17:00")).toBeNull();
    expect(hoursFromRange("9:0", "17:00")).toBeNull();
    expect(hoursFromRange("900", "1700")).toBeNull();
  });
});

describe("formatTimeRange", () => {
  it("форматирует сохранённый диапазон через тире", () => {
    expect(formatTimeRange("09:00", "17:30")).toBe("09:00–17:30");
    expect(formatTimeRange("22:00", "02:00")).toBe("22:00–02:00");
  });

  it("возвращает null без диапазона или с мусором", () => {
    expect(formatTimeRange(null, null)).toBeNull();
    expect(formatTimeRange("09:00", null)).toBeNull();
    expect(formatTimeRange("", "")).toBeNull();
    expect(formatTimeRange("09:00", "25:00")).toBeNull();
    expect(formatTimeRange("9", "17:00")).toBeNull();
  });
});

describe("обед: вычитается только при дне от 8 часов", () => {
  it("порог — 8 часов", () => {
    expect(LUNCH_MIN_DAY_HOURS).toBe(8);
  });

  it("день от 8 ч: обед вычитается", () => {
    expect(hoursFromRange("09:00", "18:00", 60)).toBe(8); // 9 ч − 1 ч
    expect(hoursFromRange("09:00", "17:00", 60)).toBe(7); // ровно 8 ч — порог включён
    expect(hoursFromRange("09:00", "17:30", 30)).toBe(8); // 8.5 ч − 0.5 ч
    expect(hoursFromRange("09:00", "18:00", 45)).toBe(8.5); // 9 ч − 45 мин = 8.25 -> 8.5
  });

  it("день короче 8 ч: обеда нет, часы целиком", () => {
    expect(hoursFromRange("09:00", "13:00", 60)).toBe(4);
    expect(hoursFromRange("09:00", "16:59", 60)).toBe(8); // 7 ч 59 мин -> 8, обед не тронут
    expect(hoursFromRange("10:00", "17:00", 45)).toBe(7);
  });

  it("calcDay показывает, сколько обеда реально вычтено", () => {
    expect(calcDay("09:00", "18:00", 60)).toEqual({ grossHours: 9, lunchMin: 60, hours: 8 });
    expect(calcDay("09:00", "13:00", 60)).toEqual({ grossHours: 4, lunchMin: 0, hours: 4 });
    expect(calcDay("09:00", "18:00")).toEqual({ grossHours: 9, lunchMin: 0, hours: 9 });
  });

  it("порог считается по диапазону, а не по часам после округления", () => {
    // 7 ч 50 мин: после округления 8 ч, но диапазон короче 8 ч — обед не вычитается
    expect(calcDay("09:00", "16:50", 60)?.lunchMin).toBe(0);
    expect(calcDay("09:00", "16:50", 60)?.hours).toBe(8);
  });

  it("ночная смена тоже подчиняется порогу", () => {
    expect(hoursFromRange("21:00", "06:00", 60)).toBe(8); // 9 ч − 1 ч
    expect(hoursFromRange("22:00", "02:00", 60)).toBe(4); // 4 ч, без обеда
  });

  it("лимит 12 ч действует на итог после обеда", () => {
    expect(hoursFromRange("08:00", "21:00", 60)).toBe(12); // 13 ч − 1 ч
    expect(hoursFromRange("08:00", "21:00", 0)).toBeNull(); // 13 ч без обеда
    expect(hoursFromRange("08:00", "22:00", 60)).toBeNull(); // 14 ч − 1 ч = 13
  });

  it("без обеда всё как раньше", () => {
    expect(hoursFromRange("09:00", "17:30")).toBe(8.5);
    expect(hoursFromRange("09:00", "17:30", 0)).toBe(8.5);
  });
});

describe("isValidLunchMin / isDayKind", () => {
  it("обед — целые минуты 0..180", () => {
    for (const v of [0, 30, 45, 60, 90, 180]) expect(isValidLunchMin(v)).toBe(true);
    for (const v of [-5, 181, 30.5, NaN, "60", null, undefined]) {
      expect(isValidLunchMin(v as unknown as number)).toBe(false);
    }
  });

  it("тип дня — work или sick", () => {
    expect(isDayKind("work")).toBe(true);
    expect(isDayKind("sick")).toBe(true);
    expect(isDayKind("vacation")).toBe(false);
    expect(isDayKind(undefined)).toBe(false);
  });
});

describe("dailyNorm / formatBalance", () => {
  it("дневная норма — пятая часть недельной", () => {
    expect(dailyNorm(20)).toBe(4);
    expect(dailyNorm(40)).toBe(8);
    expect(dailyNorm(10)).toBe(2);
  });

  it("баланс форматируется со знаком и настоящим минусом", () => {
    expect(formatBalance(2)).toBe("+2");
    expect(formatBalance(-1.5)).toBe("−1.5");
    expect(formatBalance(0)).toBe("0");
    expect(formatBalance(0.001)).toBe("0");
    expect(formatBalance(-0.001)).toBe("0");
    expect(formatBalance(3.25)).toBe("+3.25");
  });
});
