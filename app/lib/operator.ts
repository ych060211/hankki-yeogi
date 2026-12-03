import "server-only";

import { neon } from "@neondatabase/serverless";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { serverEnv } from "./server-env";

const sessionName = "hankki_operator_session";
const sessionSeconds = 7 * 24 * 60 * 60;

export class OperatorError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function database() {
  const url = serverEnv("DATABASE_URL");
  if (!url) throw new OperatorError(503, "DATABASE_URL을 설정한 뒤 운영자 기능을 사용해 주세요.");
  return neon(url, { fetchOptions: { signal: AbortSignal.timeout(8000) } });
}

export function operatorResponse(data: object, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export function operatorFailure(error: unknown) {
  return error instanceof OperatorError
    ? operatorResponse({ error: error.message }, error.status)
    : operatorResponse({ error: "요청을 처리하지 못했어요. 데이터베이스 연결과 초기 SQL 적용 상태를 확인해 주세요." }, 503);
}

export function requireSameOrigin(request: Request) {
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  if (request.headers.get("origin") !== `${url.protocol}//${host}`) {
    throw new OperatorError(403, "같은 사이트에서 요청해 주세요.");
  }
}

export async function readOperatorForm(request: Request) {
  requireSameOrigin(request);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new OperatorError(400, "입력값을 확인해 주세요.");
  }
  return body as Record<string, unknown>;
}

export function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export async function passwordHash(password: string, salt = randomBytes(16).toString("hex")) {
  const key = await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error, derived) => error ? reject(error) : resolve(derived));
  });
  return `${salt}:${key.toString("hex")}`;
}

export async function passwordMatches(password: string, stored?: string) {
  const expected = stored ?? `${"0".repeat(32)}:${"0".repeat(128)}`;
  const actual = await passwordHash(password, expected.split(":")[0]);
  return timingSafeEqual(Buffer.from(actual), Buffer.from(expected)) && Boolean(stored);
}

async function sessionHash() {
  const token = (await cookies()).get(sessionName)?.value;
  return token && /^[a-f0-9]{64}$/.test(token) ? digest(token) : undefined;
}

export async function currentOperator() {
  const hash = await sessionHash();
  if (!hash) return null;
  const [operator] = await database()`
    SELECT a.id, a.email FROM operator_accounts a
    JOIN operator_sessions s ON s.operator_id = a.id
    WHERE s.token_hash = ${hash} AND s.expires_at > now()
  `;
  return (operator as { id: string; email: string }) ?? null;
}

export async function requireOperator() {
  const operator = await currentOperator();
  if (!operator) throw new OperatorError(401, "운영자 로그인이 필요해요.");
  return operator;
}

export async function startSession(operatorId: string, request: Request) {
  const token = randomBytes(32).toString("hex");
  const sql = database();
  const previous = await sessionHash();
  await sql.transaction([
    sql`DELETE FROM operator_sessions WHERE expires_at <= now() OR token_hash = ${previous ?? ""}`,
    sql`INSERT INTO operator_sessions (token_hash, operator_id, expires_at)
        VALUES (${digest(token)}, ${operatorId}, now() + interval '7 days')`,
  ]);
  (await cookies()).set(sessionName, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" || new URL(request.url).protocol === "https:",
    path: "/", maxAge: sessionSeconds,
  });
}

export async function endSession() {
  const hash = await sessionHash();
  if (hash) await database()`DELETE FROM operator_sessions WHERE token_hash = ${hash}`;
  (await cookies()).delete(sessionName);
}

export async function limitAccountAttempts(sql: ReturnType<typeof database>, identifier: string) {
  const emailHash = digest(identifier);
  const [limit] = await sql`
    INSERT INTO operator_login_attempts (email_hash, attempts, window_started_at)
    VALUES (${emailHash}, 1, now())
    ON CONFLICT (email_hash) DO UPDATE SET
      attempts = CASE WHEN operator_login_attempts.window_started_at < now() - interval '15 minutes'
                      THEN 1 ELSE least(operator_login_attempts.attempts + 1, 9) END,
      window_started_at = CASE WHEN operator_login_attempts.window_started_at < now() - interval '15 minutes'
                              THEN now() ELSE operator_login_attempts.window_started_at END
    RETURNING attempts
  `;
  if (limit.attempts > 8) throw new OperatorError(429, "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.");
}
