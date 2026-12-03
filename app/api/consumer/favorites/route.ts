import { currentConsumer } from "../../../lib/consumer";
import { database, operatorFailure, operatorResponse } from "../../../lib/operator";

export async function GET() {
  try {
    const consumer = await currentConsumer();
    if (!consumer) return operatorResponse({ error: "소비자 로그인이 필요해요." }, 401);

    const rows = await database()`
      SELECT restaurant_id FROM consumer_favorites
      WHERE consumer_id = ${consumer.id}
      ORDER BY created_at DESC, restaurant_id
    `;
    return operatorResponse({ nickname: consumer.nickname, restaurantIds: rows.map((row) => row.restaurant_id) });
  } catch (error) {
    return operatorFailure(error);
  }
}
