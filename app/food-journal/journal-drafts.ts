import { journalUuid, type JournalRole } from "./model";

export type DraftFields = { restaurantId: string; title: string; category: string; body: string };
export type DraftAttachment = { id: string; kind: "upload" | "image"; altText: string; expiresAt?: string };
export type JournalSubmission = DraftFields & {
  images: { uploadId?: string; imageId?: string; altText: string }[];
  updatedAt?: string;
};
export type StoredJournal = {
  fields: DraftFields;
  images: DraftAttachment[];
  updatedAt?: string;
  requestId?: string;
  pending?: JournalSubmission;
  savedAt: number;
};

export const operatorJournalSessionChanged = "hankki-journal-operator-session";
const draftPrefix = (role: JournalRole, accountId: string) => `hankki-journal-draft:v1:${role}:${accountId}:`;
export const journalDraftKey = (role: JournalRole, accountId: string, postId?: string) => draftPrefix(role, accountId) + (postId ?? "new");
export const journalLogoutKey = (role: JournalRole, accountId: string) => draftPrefix(role, accountId) + "logout";

export function readJournalDraft(key: string): StoredJournal | undefined {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? "null");
    if (!stored || !Number.isFinite(stored.savedAt) || !stored.fields ||
      !["restaurantId", "title", "category", "body"].every((field) => typeof stored.fields[field] === "string") ||
      !Array.isArray(stored.images) || stored.images.length > 5 ||
      !stored.images.every((image) => journalUuid(image?.id) && ["upload", "image"].includes(image.kind)
        && typeof image.altText === "string") ||
      (stored.requestId !== undefined && !journalUuid(stored.requestId))) return;
    return stored;
  } catch { /* The editor also works without localStorage. */ }
}

export function journalLogoutMarker(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function saveJournalDraft(key: string, logoutKey: string, marker: string | null, draft: StoredJournal) {
  try {
    if (localStorage.getItem(logoutKey) !== marker) return false;
    localStorage.setItem(key, JSON.stringify(draft));
    return true;
  } catch { return false; }
}

export function removeJournalDraft(key: string) {
  try { localStorage.removeItem(key); } catch { /* Storage is optional. */ }
}

export function clearJournalAccountDrafts(role: JournalRole, accountId: unknown) {
  if (!journalUuid(accountId)) return;
  try {
    const prefix = draftPrefix(role, accountId);
    const marker = journalLogoutKey(role, accountId);
    const revision = `${Date.now()}:${Math.random()}`;
    const keys = Object.keys(localStorage).filter((key) => key.startsWith(prefix) && key !== marker);
    // Reserve the marker before clearing drafts. If the quota is full,
    // deleting the drafts first may free enough room for a second attempt.
    try { localStorage.setItem(marker, revision); } catch { /* Retry after removal. */ }
    for (const key of keys) localStorage.removeItem(key);
    if (localStorage.getItem(marker) !== revision) localStorage.setItem(marker, revision);
  } catch { /* Storage is optional. */ }
}

export function notifyOperatorJournalSession() {
  window.dispatchEvent(new Event(operatorJournalSessionChanged));
  try { localStorage.setItem(operatorJournalSessionChanged, `${Date.now()}:${Math.random()}`); } catch { /* Storage is optional. */ }
}
