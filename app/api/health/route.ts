import { neon } from "@neondatabase/serverless";
import { serverEnv } from "../../lib/server-env";

type ConnectionStatus = "ok" | "missing_config" | "unavailable";

async function checkDatabase(): Promise<ConnectionStatus> {
  const connectionString = serverEnv("DATABASE_URL");
  if (!connectionString) return "missing_config";
  try {
    const sql = neon(connectionString, { fetchOptions: { signal: AbortSignal.timeout(8000) } });
    await sql`SELECT 1`;
    return "ok";
  } catch {
    return "unavailable";
  }
}

async function checkOpenAI(): Promise<ConnectionStatus> {
  const key = serverEnv("OPENAI_API_KEY");
  if (!key) return "missing_config";
  try {
    const response = await fetch("https://api.openai.com/v1/models", {
      headers: { Authorization: `Bearer ${key}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    await response.body?.cancel();
    return response.ok ? "ok" : "unavailable";
  } catch {
    return "unavailable";
  }
}

export async function GET() {
  if (process.env.NODE_ENV !== "development") {
    return new Response(null, { status: 404 });
  }

  const [database, openai] = await Promise.all([checkDatabase(), checkOpenAI()]);
  const kakaoRest = serverEnv("KAKAO_REST_API_KEY") ? "configured" : "missing_config";
  const ok = database === "ok" && openai === "ok" && kakaoRest === "configured";
  return Response.json({ database, openai, kakaoRest }, {
    status: ok ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
