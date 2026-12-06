import { database, operatorFailure, operatorResponse } from "../../../lib/operator";

export async function GET() {
  try {
    const reviews = await database()`
      SELECT r.id, r.restaurant_id AS "restaurantId", p.name AS "restaurantName",
             a.nickname, r.rating, left(r.body, 240) AS excerpt
      FROM restaurant_reviews r
      JOIN consumer_accounts a ON a.id = r.consumer_id
      JOIN operator_restaurants p ON p.id = r.restaurant_id
      ORDER BY r.created_at DESC, r.id DESC
      LIMIT 3
    `;
    return operatorResponse({ reviews });
  } catch (error) {
    return operatorFailure(error);
  }
}
