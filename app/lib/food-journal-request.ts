import "server-only";

import { boundedBody, journalId, parseJournalPost, requireJournalAuthor } from "./food-journal";
import { saveJournalPost } from "./food-journal-posts";
import { OperatorError, operatorResponse, requireSameOrigin } from "./operator";

export async function writeJournalPost(request: Request, postId?: string) {
  requireSameOrigin(request);
  const author = await requireJournalAuthor(new URL(request.url).searchParams.get("role"));
  const id = postId ?? journalId(request.headers.get("idempotency-key"));
  const bytes = await boundedBody(request, 256 * 1024);
  let body: unknown;
  try { body = JSON.parse(bytes.toString("utf8")); } catch { throw new OperatorError(400, "게시글 입력값을 확인해 주세요."); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new OperatorError(400, "게시글 입력값을 확인해 주세요.");
  const editing = postId !== undefined;
  const saved = await saveJournalPost(id, parseJournalPost(body as Record<string, unknown>, author.role, editing), author, editing);
  return operatorResponse(saved, editing || saved.replayed ? 200 : 201);
}
