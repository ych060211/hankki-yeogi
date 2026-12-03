import { currentConsumer } from "../../../../lib/consumer";
import { database, operatorFailure, operatorResponse, requireSameOrigin } from "../../../../lib/operator";

type Context = { params: Promise<{ restaurantId: string }> };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function writeFavorite(request: Request, context: Context, favorite: boolean) {
  try {
    requireSameOrigin(request);
    const consumer = await currentConsumer();
    if (!consumer) return operatorResponse({ error: "소비자 로그인이 필요해요." }, 401);

    const { restaurantId } = await context.params;
    if (!uuid.test(restaurantId)) {
      return operatorResponse({ error: "음식점 ID를 확인해 주세요." }, 400);
    }

    const sql = database();
    if (favorite) {
      const [restaurant] = await sql`
        WITH restaurant AS (
          SELECT id FROM operator_restaurants WHERE id = ${restaurantId} FOR KEY SHARE
        ), saved AS (
          INSERT INTO consumer_favorites (consumer_id, restaurant_id)
          SELECT ${consumer.id}::uuid, id FROM restaurant
          ON CONFLICT (consumer_id, restaurant_id) DO NOTHING
        )
        SELECT id FROM restaurant
      `;
      if (!restaurant) return operatorResponse({ error: "음식점을 찾을 수 없어요." }, 404);
      return operatorResponse({ restaurantId: restaurant.id, favorite: true });
    }

    await sql`
      DELETE FROM consumer_favorites
      WHERE consumer_id = ${consumer.id} AND restaurant_id = ${restaurantId}
    `;
    return operatorResponse({ restaurantId: restaurantId.toLowerCase(), favorite: false });
  } catch (error) {
    return operatorFailure(error);
  }
}

export function PUT(request: Request, context: Context) {
  return writeFavorite(request, context, true);
}

export function DELETE(request: Request, context: Context) {
  return writeFavorite(request, context, false);
}
