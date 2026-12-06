import {
  currentOperator, database, endSession, limitAccountAttempts, OperatorError, operatorFailure,
  operatorResponse, passwordHash, passwordMatches, readOperatorForm, startSession,
} from "../../../lib/operator";

export async function GET() {
  try {
    database();
    const operator = await currentOperator();
    return operatorResponse({ email: operator?.email ?? null, accountId: operator?.id ?? null });
  } catch (error) {
    return operatorFailure(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = await readOperatorForm(request);
    if (body.action === "logout") {
      const operator = await currentOperator().catch(() => null);
      await endSession();
      return operatorResponse({ email: null, accountId: operator?.id ?? null });
    }
    if (body.action !== "login" && body.action !== "register") {
      throw new OperatorError(400, "계정 요청을 확인해 주세요.");
    }

    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || password.length > 128) {
      throw new OperatorError(400, "이메일과 12~128자의 비밀번호를 입력해 주세요.");
    }

    const sql = database();
    await limitAccountAttempts(sql, email);

    let operatorId: string;
    if (body.action === "register") {
      const hash = await passwordHash(password);
      const [operator] = await sql`
        INSERT INTO operator_accounts (email, password_hash) VALUES (${email}, ${hash})
        ON CONFLICT (email) DO NOTHING RETURNING id
      `;
      if (!operator) throw new OperatorError(409, "계정을 만들 수 없어요. 기존 계정으로 로그인해 보세요.");
      operatorId = operator.id;
    } else {
      const [operator] = await sql`SELECT id, password_hash FROM operator_accounts WHERE email = ${email}`;
      if (!(await passwordMatches(password, operator?.password_hash))) {
        throw new OperatorError(401, "이메일 또는 비밀번호를 확인해 주세요.");
      }
      operatorId = operator.id;
    }
    await startSession(operatorId, request);
    return operatorResponse({ email }, body.action === "register" ? 201 : 200);
  } catch (error) {
    return operatorFailure(error);
  }
}
