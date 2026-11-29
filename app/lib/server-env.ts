import "server-only";

type ServerVariable = "DATABASE_URL" | "KAKAO_REST_API_KEY" | "OPENAI_API_KEY";

export function serverEnv(name: ServerVariable) {
  return process.env[name]?.trim() || undefined;
}
