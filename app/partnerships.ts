export const maxPartnerships = 20;
export const partnershipFields = {
  organizationName: { label: "제휴 기관 및 단체명", max: 100 },
  benefit: { label: "제휴 혜택", max: 500 },
  eligibilityConditions: { label: "적용 대상 및 조건", max: 500 },
} as const;

export type Partnership = {
  id?: string;
  organizationName: string;
  benefit: string;
  eligibilityConditions: string;
  startsOn: string;
  endsOn: string;
};

export function isCalendarDate(date: string) {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date) || date.startsWith("0000-")) return false;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

const koreanDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
});

export function seoulDate(now = new Date()) {
  return koreanDate.format(now);
}
