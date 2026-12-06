import { currentConsumer, endConsumerSession, startConsumerSession } from "../../../lib/consumer";
import {
  database, limitAccountAttempts, OperatorError, operatorFailure, operatorResponse, passwordHash,
  passwordMatches, readOperatorForm,
} from "../../../lib/operator";

export async function GET() {
  try {
    const consumer = await currentConsumer();
    return operatorResponse({ nickname: consumer?.nickname ?? null, accountId: consumer?.id ?? null });
  } catch (error) {
    return operatorFailure(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = await readOperatorForm(request);
    if (body.action === "logout") {
      const consumer = await currentConsumer().catch(() => null);
      await endConsumerSession();
      return operatorResponse({ nickname: null, accountId: consumer?.id ?? null });
    }
    const registering = body.action === "register";
    if (!registering && body.action !== "login") throw new OperatorError(400, "계정 요청을 확인해 주세요.");

    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const nickname = typeof body.nickname === "string" ? body.nickname.trim() : "";
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || password.length > 128) {
      throw new OperatorError(400, "이메일과 12~128자의 비밀번호를 입력해 주세요.");
    }
    if (registering && (nickname.length < 2 || nickname.length > 30)) {
      throw new OperatorError(400, "닉네임을 2~30자로 입력해 주세요.");
    }

    const sql = database();
    await limitAccountAttempts(sql, `consumer:${email}`);
    let account;
    if (registering) {
      const hash = await passwordHash(password);
      [account] = await sql`
        INSERT INTO consumer_accounts (email, nickname, password_hash) VALUES (${email}, ${nickname}, ${hash})
        ON CONFLICT (email) DO NOTHING RETURNING id, nickname
      `;
      if (!account) throw new OperatorError(409, "계정을 만들 수 없어요. 기존 계정으로 로그인해 보세요.");
    } else {
      [account] = await sql`SELECT id, nickname, password_hash FROM consumer_accounts WHERE email = ${email}`;
      if (!(await passwordMatches(password, account?.password_hash))) {
        throw new OperatorError(401, "이메일 또는 비밀번호를 확인해 주세요.");
      }
    }
    await startConsumerSession(account.id, request);
    return operatorResponse({ nickname: account.nickname }, registering ? 201 : 200);
  } catch (error) {
    return operatorFailure(error);
  }
}
