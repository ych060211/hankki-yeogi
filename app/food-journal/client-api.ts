export const journalApi = "/api/food-journal";

export class JournalRequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function journalRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, { cache: "no-store", ...options });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new JournalRequestError(response.status, typeof data?.error === "string" ? data.error : "요청을 처리하지 못했어요.");
  }
  if (!data || typeof data !== "object") throw new Error("서버 응답을 확인하지 못했어요.");
  return data as T;
}
