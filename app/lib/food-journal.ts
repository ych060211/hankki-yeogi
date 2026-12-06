import "server-only";

import { currentConsumer } from "./consumer";
import { currentOperator, OperatorError } from "./operator";
import { journalCategories as categories } from "../food-journal/model";

export const maxImageBytes = 3_000_000;
export const validCategories = [...categories.consumer, ...categories.operator];
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function journalId(value: unknown) {
  if (typeof value !== "string" || !uuidPattern.test(value)) {
    throw new OperatorError(400, "올바른 ID를 입력해 주세요.");
  }
  return value.toLowerCase();
}

export async function requireJournalAuthor(role: unknown) {
  if (role !== "consumer" && role !== "operator") throw new OperatorError(400, "작성자 유형을 선택해 주세요.");
  const account = role === "consumer" ? await currentConsumer() : await currentOperator();
  if (!account) throw new OperatorError(401, "선택한 작성자 유형으로 로그인해 주세요.");
  return {
    role,
    consumerId: role === "consumer" ? account.id : null,
    operatorId: role === "operator" ? account.id : null,
  };
}

export type JournalAuthor = Awaited<ReturnType<typeof requireJournalAuthor>>;
export type JournalImageInput = { uploadId: string | null; imageId: string | null; altText: string };

function plainText(value: unknown, max: number, optional = false) {
  if (value === undefined && optional) return "";
  const text = typeof value === "string" ? value.trim() : null;
  if (text === null || (!optional && !text) || Array.from(text).length > max || text.includes("\u0000")) {
    throw new OperatorError(400, "텍스트 입력값과 글자 수를 확인해 주세요.");
  }
  return text;
}

export function journalTimestamp(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(value)
    || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 23) !== value.slice(0, 23)) {
    throw new OperatorError(400, "날짜 또는 게시글 수정 버전을 확인해 주세요.");
  }
  return value;
}

export function parseJournalPost(body: Record<string, unknown>, role: JournalAuthor["role"], editing: boolean) {
  const category = body.category;
  if (typeof category !== "string" || !categories[role].includes(category)) {
    throw new OperatorError(400, "작성자 유형에 맞는 카테고리를 선택해 주세요.");
  }
  if (!Array.isArray(body.images) || body.images.length < 1 || body.images.length > 5) {
    throw new OperatorError(400, "대표 이미지 1장과 추가 이미지 최대 4장을 선택해 주세요.");
  }
  const seen = new Set<string>();
  const images: JournalImageInput[] = body.images.map((item: unknown) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new OperatorError(400, "이미지 정보를 확인해 주세요.");
    const { uploadId, imageId, altText } = item as Record<string, unknown>;
    if ((uploadId === undefined) === (imageId === undefined) || (!editing && imageId !== undefined)) {
      throw new OperatorError(400, "기존 이미지 또는 임시 이미지 중 하나를 지정해 주세요.");
    }
    const id = journalId(uploadId ?? imageId);
    if (seen.has(id)) throw new OperatorError(400, "같은 이미지를 중복 등록할 수 없어요.");
    seen.add(id);
    return { uploadId: uploadId === undefined ? null : id, imageId: imageId === undefined ? null : id, altText: plainText(altText, 250, true) };
  });
  return {
    title: plainText(body.title, 120),
    body: plainText(body.body, 20_000),
    category,
    restaurantId: journalId(body.restaurantId),
    updatedAt: editing ? journalTimestamp(body.updatedAt) : null,
    images,
  };
}

export function readJournalPage(params: URLSearchParams) {
  const rawLimit = params.get("limit") ?? "20";
  if (!/^\d{1,2}$/.test(rawLimit) || Number(rawLimit) < 1 || Number(rawLimit) > 50) {
    throw new OperatorError(400, "한 페이지는 최대 50개까지 조회할 수 있어요.");
  }
  const encoded = params.get("cursor");
  if (encoded === null) return { limit: Number(rawLimit), cursor: null };
  try {
    if (encoded.length > 120 || !/^[A-Za-z0-9_-]+$/.test(encoded)) throw new Error();
    const [at, id] = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    return { limit: Number(rawLimit), cursor: { at: journalTimestamp(at), id: journalId(id) } };
  } catch {
    throw new OperatorError(400, "페이지 커서를 확인해 주세요.");
  }
}

export async function boundedBody(request: Request, max: number) {
  if (Number(request.headers.get("content-length")) > max) throw new OperatorError(413, "요청 용량이 너무 커요.");
  const reader = request.body?.getReader();
  if (!reader) throw new OperatorError(400, "요청 내용이 필요해요.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > max) {
        await reader.cancel().catch(() => undefined);
        throw new OperatorError(413, "요청 용량이 너무 커요.");
      }
      chunks.push(chunk.value);
    }
    return Buffer.concat(chunks, size);
  } finally {
    reader.releaseLock();
  }
}
