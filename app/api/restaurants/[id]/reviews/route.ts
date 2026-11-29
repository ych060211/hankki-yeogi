import { currentConsumer, requireConsumer } from "../../../../lib/consumer";
import { database, OperatorError, operatorFailure, operatorResponse, readOperatorForm } from "../../../../lib/operator";

type Context = { params: Promise<{ id: string }> };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function restaurantId(context: Context) {
  const { id } = await context.params;
  if (!uuid.test(id)) throw new OperatorError(404, "음식점을 찾을 수 없어요.");
  return id;
}

export async function GET(_request: Request, context: Context) {
  try {
    const id = await restaurantId(context);
    const consumer = await currentConsumer();
    const sql = database();
    const [summary, reviews] = await sql.transaction([
      sql`SELECT count(r.id)::int AS count, avg(r.rating)::float8 AS average
          FROM operator_restaurants p LEFT JOIN restaurant_reviews r ON r.restaurant_id = p.id
          WHERE p.id = ${id} GROUP BY p.id`,
      sql`SELECT r.id, a.nickname, r.rating, r.body, r.created_at AS "createdAt",
                 COALESCE(r.consumer_id = ${consumer?.id ?? null}::uuid, false) AS mine
          FROM restaurant_reviews r JOIN consumer_accounts a ON a.id = r.consumer_id
          WHERE r.restaurant_id = ${id} ORDER BY r.created_at DESC, r.id`,
    ], { isolationLevel: "RepeatableRead", readOnly: true });
    if (!summary[0]) throw new OperatorError(404, "음식점을 찾을 수 없어요.");
    return operatorResponse({ ...summary[0], reviews, nickname: consumer?.nickname ?? null });
  } catch (error) {
    return operatorFailure(error);
  }
}

async function write(request: Request, context: Context, method: "POST" | "PATCH" | "DELETE") {
  try {
    const form = await readOperatorForm(request);
    const consumer = await requireConsumer();
    const id = await restaurantId(context);
    const sql = database();
    if (method !== "POST" && (typeof form.id !== "string" || !uuid.test(form.id))) {
      throw new OperatorError(400, "후기 정보를 확인해 주세요.");
    }
    if (method === "DELETE") {
      const [deleted] = await sql`DELETE FROM restaurant_reviews
        WHERE id = ${form.id} AND restaurant_id = ${id} AND consumer_id = ${consumer.id} RETURNING id`;
      if (!deleted) throw new OperatorError(404, "수정하거나 삭제할 수 있는 후기를 찾지 못했어요.");
      return operatorResponse({ id: deleted.id });
    }

    const rating = form.rating;
    const body = typeof form.body === "string" ? form.body.trim() : "";
    if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5 || !body || body.length > 1000) {
      throw new OperatorError(400, "별점 1~5점과 1~1,000자의 후기를 입력해 주세요.");
    }
    if (method === "PATCH") {
      const [updated] = await sql`UPDATE restaurant_reviews SET rating = ${rating}, body = ${body}
        WHERE id = ${form.id} AND restaurant_id = ${id} AND consumer_id = ${consumer.id} RETURNING id`;
      if (!updated) throw new OperatorError(404, "수정하거나 삭제할 수 있는 후기를 찾지 못했어요.");
      return operatorResponse({ id: updated.id });
    }
    const [created] = await sql`INSERT INTO restaurant_reviews (restaurant_id, consumer_id, rating, body)
      SELECT id, ${consumer.id}, ${rating}, ${body} FROM operator_restaurants WHERE id = ${id}
      ON CONFLICT (restaurant_id, consumer_id) DO NOTHING RETURNING id`;
    if (!created) {
      const [exists] = await sql`SELECT id FROM operator_restaurants WHERE id = ${id}`;
      if (!exists) throw new OperatorError(404, "음식점을 찾을 수 없어요.");
      throw new OperatorError(409, "이미 후기를 작성했어요. 작성한 후기를 수정할 수 있어요.");
    }
    return operatorResponse({ id: created.id }, 201);
  } catch (error) {
    return operatorFailure(error);
  }
}

export function POST(request: Request, context: Context) { return write(request, context, "POST"); }
export function PATCH(request: Request, context: Context) { return write(request, context, "PATCH"); }
export function DELETE(request: Request, context: Context) { return write(request, context, "DELETE"); }
