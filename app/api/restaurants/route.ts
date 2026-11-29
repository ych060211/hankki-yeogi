import { database } from "../../lib/operator";
import { serverEnv } from "../../lib/server-env";

export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  if (!serverEnv("DATABASE_URL")) {
    return Response.json({ error: "음식점 데이터베이스 연결이 설정되지 않았습니다. DATABASE_URL을 확인해 주세요." }, { status: 503, headers });
  }

  try {
    const restaurants = await database()`
      SELECT id, name, address, category, menu, price, promotion, latitude AS lat, longitude AS lng
      FROM operator_restaurants
      ORDER BY created_at DESC, id
    `;
    return Response.json({ restaurants }, { headers });
  } catch (error) {
    const schemaMissing = error && typeof error === "object" && "code" in error && error.code === "42P01";
    const promotionMissing = error && typeof error === "object" && "code" in error && error.code === "42703";
    return Response.json({
      error: promotionMissing ? "음식점 소개문 초기 SQL을 Neon에 적용해 주세요." : schemaMissing
        ? "음식점 테이블이 없습니다. Neon에 초기 스키마를 적용해 주세요."
        : "데이터베이스에서 음식점 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
    }, { status: 503, headers });
  }
}
