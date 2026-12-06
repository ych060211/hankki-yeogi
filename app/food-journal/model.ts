export const journalCategories = {
  consumer: ["나의 한 끼", "동네 맛집 발견"],
  operator: ["사장님의 이야기", "메뉴 이야기", "우리 가게 소식"],
};
export type JournalRole = keyof typeof journalCategories;
export type JournalImage = { id: string; url: string; altText: string; width: number; height: number; position: number };
export type JournalPost = {
  id: string; title: string; category: string; role: JournalRole; authorName: string;
  restaurantId: string | null; restaurantName: string | null;
  createdAt: string; publishedAt: string | null; updatedAt: string;
};
export type JournalSummary = JournalPost & { cover: Omit<JournalImage, "position"> | null; excerpt: string };
export type JournalDetailData = JournalPost & { body: string; images: JournalImage[] };
export type JournalPageData = { posts: JournalSummary[]; nextCursor: string | null };
export const journalRoleLabels = { consumer: "소비자", operator: "사업자" };

export function journalRole(value: unknown): JournalRole | undefined {
  return value === "consumer" || value === "operator" ? value : undefined;
}

export function journalUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

export function journalReturnPath(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  if (value === "/food-journal/new") return value;
  const match = /^\/food-journal\/([a-f0-9-]+)\/edit(?:\?role=(consumer|operator))?$/i.exec(value);
  if (match && journalUuid(match[1]) && (!match[2] || journalRole(match[2]))) return value;
}

export function journalLogin(path: string) {
  return "/login?" + new URLSearchParams({ returnTo: path });
}

export function journalAccount(role: JournalRole) {
  return role === "consumer" ? "/consumer" : "/operator";
}

export function journalOwnerPath(id: string, role: JournalRole, view = false) {
  return `/food-journal/${id}/edit?role=${role}${view ? "&view=1" : ""}`;
}

export function journalImageUrl(value: string) {
  try {
    const url = new URL(value);
    const match = /^\/[^/]+\/image\/upload\/v\d+\/hankki-yeogi\/food-journal\/([a-f0-9-]+)-public\.webp$/i.exec(url.pathname);
    if (url.origin === "https://res.cloudinary.com" && !url.username && !url.password && !url.search && !url.hash &&
      match && journalUuid(match[1])) return url.href;
  } catch { /* Treat invalid addresses as absent. */ }
}

const dateFormat = new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeZone: "Asia/Seoul" });

export function journalDate(value: string) {
  return dateFormat.format(new Date(value));
}
