import "server-only";

import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { database, digest, OperatorError } from "./operator";

const cookieName = "hankki_consumer_session";

async function sessionHash() {
  const token = (await cookies()).get(cookieName)?.value;
  return token && /^[a-f0-9]{64}$/.test(token) ? digest(token) : undefined;
}

export async function currentConsumer() {
  const hash = await sessionHash();
  if (!hash) return null;
  const [account] = await database()`
    SELECT a.id, a.nickname FROM consumer_accounts a
    JOIN consumer_sessions s ON s.consumer_id = a.id
    WHERE s.token_hash = ${hash} AND s.expires_at > now()
  `;
  return (account as { id: string; nickname: string }) ?? null;
}

export async function requireConsumer() {
  const account = await currentConsumer();
  if (!account) throw new OperatorError(401, "후기를 작성하려면 소비자 로그인이 필요해요.");
  return account;
}

export async function startConsumerSession(id: string, request: Request) {
  const token = randomBytes(32).toString("hex");
  const hash = await sessionHash();
  const sql = database();
  await sql.transaction([
    sql`DELETE FROM consumer_sessions WHERE expires_at <= now() OR token_hash = ${hash ?? ""}`,
    sql`INSERT INTO consumer_sessions (token_hash, consumer_id, expires_at)
        VALUES (${digest(token)}, ${id}, now() + interval '7 days')`,
  ]);
  (await cookies()).set(cookieName, token, {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: 7 * 24 * 60 * 60,
    secure: process.env.NODE_ENV === "production" || new URL(request.url).protocol === "https:",
  });
}

export async function endConsumerSession() {
  const hash = await sessionHash();
  if (hash) await database()`DELETE FROM consumer_sessions WHERE token_hash = ${hash}`;
  (await cookies()).delete(cookieName);
}
