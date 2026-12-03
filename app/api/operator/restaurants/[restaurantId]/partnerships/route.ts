import { database, operatorFailure, operatorResponse, requireOperator } from "../../../../../lib/operator";
import { isUuid } from "../../../../../lib/restaurant-partnerships";

type Context = { params: Promise<{ restaurantId: string }> };

export async function GET(_request: Request, { params }: Context) {
  try {
    const operator = await requireOperator();
    const { restaurantId } = await params;
    if (!isUuid(restaurantId)) return operatorResponse({ error: "음식점 정보를 확인해 주세요." }, 400);

    const rows = await database()`
      SELECT p.id, p.organization_name AS "organizationName", p.benefit,
             p.eligibility_conditions AS "eligibilityConditions",
             to_char(p.starts_on, 'YYYY-MM-DD') AS "startsOn",
             to_char(p.ends_on, 'YYYY-MM-DD') AS "endsOn",
             p.created_at AS "createdAt", p.updated_at AS "updatedAt"
      FROM operator_restaurants r
      LEFT JOIN restaurant_partnerships p ON p.restaurant_id = r.id
      WHERE r.id = ${restaurantId} AND r.operator_id = ${operator.id}
      ORDER BY p.starts_on DESC, p.created_at DESC, p.id
    `;
    if (!rows.length) return operatorResponse({ error: "관리할 음식점을 찾지 못했어요." }, 404);
    return operatorResponse({ partnerships: rows.filter((row) => row.id !== null) });
  } catch (error) {
    return operatorFailure(error);
  }
}
