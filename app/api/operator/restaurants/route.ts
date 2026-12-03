import { categories } from "../../../restaurants";
import { database, OperatorError, operatorFailure, operatorResponse, readOperatorForm, requireOperator } from "../../../lib/operator";
import { restaurantAddress } from "../../../lib/restaurant-address";
import { isUuid, parsePartnerships } from "../../../lib/restaurant-partnerships";

export async function GET() {
  try {
    const operator = await requireOperator();
    const restaurants = await database()`
      SELECT id, name, address, category, menu, price, hours, closed_days AS "closedDays",
             features, atmosphere, price_range AS "priceRange", promotion, latitude, longitude
      FROM operator_restaurants
      WHERE operator_id = ${operator.id} ORDER BY created_at DESC, id
    `;
    return operatorResponse({ restaurants });
  } catch (error) {
    return operatorFailure(error);
  }
}

function restaurantId(value: unknown) {
  if (!isUuid(value)) {
    throw new OperatorError(400, "음식점 정보를 확인해 주세요.");
  }
  return value;
}

async function save(request: Request, update: boolean) {
  try {
    const body = await readOperatorForm(request);
    const operator = await requireOperator();
    const field = (key: string, label: string, max: number, required = true) => {
      const value = typeof body[key] === "string" ? body[key].trim() : "";
      if ((required && !value) || value.length > max) {
        throw new OperatorError(400, `${label}을(를) ${required ? "1~" : ""}${max}자 이내로 입력해 주세요.`);
      }
      return value;
    };
    const name = field("name", "음식점 이름", 80);
    const address = field("address", "주소", 100);
    const category = categories.find((item) => item === body.category);
    if (!category) throw new OperatorError(400, "음식 카테고리를 선택해 주세요.");
    const menu = field("menu", "대표 메뉴", 80);
    const price = body.price;
    if (typeof price !== "number" || !Number.isInteger(price) || price < 0 || price > 10000000) {
      throw new OperatorError(400, "가격은 0~10,000,000원 사이의 정수로 입력해 주세요.");
    }
    const hours = field("hours", "영업시간", 120);
    const closedDays = field("closedDays", "휴무일", 80);
    const features = field("features", "주요 특징", 500, false);
    const atmosphere = field("atmosphere", "분위기", 120, false);
    const priceRange = field("priceRange", "가격대", 80, false);
    const promotionApproved = body.promotionApproved === true;
    if (promotionApproved && typeof body.promotion !== "string") {
      throw new OperatorError(400, "승인할 홍보 소개문을 확인해 주세요.");
    }
    const promotion = promotionApproved ? field("promotion", "홍보 소개문", 600, false) : "";
    const partnerships = parsePartnerships(body.partnerships, update);

    const sql = database();
    const id = update ? restaurantId(body.id) : undefined;
    const [existing] = id ? await sql`
      SELECT address, latitude, longitude FROM operator_restaurants WHERE id = ${id} AND operator_id = ${operator.id}
    ` : [];
    if (id && !existing) throw new OperatorError(404, "관리할 음식점을 찾지 못했어요.");

    const point = existing?.address === address
      ? { lat: existing.latitude, lng: existing.longitude }
      : await restaurantAddress(address);
    const partnershipCheck = partnerships === undefined ? sql`` : sql`
      AND NOT EXISTS (
        SELECT 1 FROM submitted s
        WHERE s.id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM restaurant_partnerships p
          WHERE p.id = s.id AND p.restaurant_id = ${id ?? null}::uuid
        )
      )
    `;
    const saveRestaurant = id ? sql`
      UPDATE operator_restaurants
      SET name = ${name}, address = ${address}, category = ${category}, menu = ${menu},
          price = ${price}, hours = ${hours}, closed_days = ${closedDays}, features = ${features},
          atmosphere = ${atmosphere}, price_range = ${priceRange},
          promotion = CASE WHEN ${promotionApproved} THEN ${promotion} ELSE promotion END,
          latitude = ${point.lat}, longitude = ${point.lng}
      WHERE id = ${id} AND operator_id = ${operator.id} ${partnershipCheck}
      RETURNING id
    ` : sql`
      INSERT INTO operator_restaurants
        (operator_id, name, address, category, menu, price, hours, closed_days, features, atmosphere, price_range, promotion, latitude, longitude)
      VALUES
        (${operator.id}, ${name}, ${address}, ${category}, ${menu}, ${price}, ${hours}, ${closedDays}, ${features}, ${atmosphere}, ${priceRange}, ${promotion}, ${point.lat}, ${point.lng})
      RETURNING id
    `;

    if (partnerships === undefined) {
      const [saved] = await saveRestaurant;
      if (!saved) throw new OperatorError(404, "관리할 음식점을 찾지 못했어요.");
      return operatorResponse({ id: saved.id }, id ? 200 : 201);
    }

    const saveWithPartnerships = sql`
      WITH submitted AS (
        SELECT * FROM jsonb_to_recordset(${JSON.stringify(partnerships)}::jsonb) AS p(
          id uuid, organization_name text, benefit text, eligibility_conditions text,
          starts_on date, ends_on date
        )
      ), saved AS (
        ${saveRestaurant}
      ), removed AS (
        DELETE FROM restaurant_partnerships p USING saved r
        WHERE p.restaurant_id = r.id AND NOT EXISTS (SELECT 1 FROM submitted s WHERE s.id = p.id)
      ), changed AS (
        UPDATE restaurant_partnerships p
        SET organization_name = s.organization_name, benefit = s.benefit,
            eligibility_conditions = s.eligibility_conditions, starts_on = s.starts_on,
            ends_on = s.ends_on, updated_at = statement_timestamp()
        FROM saved r CROSS JOIN submitted s
        WHERE p.restaurant_id = r.id AND p.id = s.id
      ), added AS (
        INSERT INTO restaurant_partnerships
          (restaurant_id, organization_name, benefit, eligibility_conditions, starts_on, ends_on)
        SELECT r.id, s.organization_name, s.benefit, s.eligibility_conditions, s.starts_on, s.ends_on
        FROM saved r CROSS JOIN submitted s WHERE s.id IS NULL
      )
      SELECT id FROM saved
    `;

    // Acquire the parent lock in a separate statement so validation sees any
    // partnership changes committed by the previous writer after waiting.
    const lockRestaurant = id ? sql`
      SELECT id FROM operator_restaurants
      WHERE id = ${id} AND operator_id = ${operator.id}
      FOR UPDATE
    ` : undefined;
    const results = await sql.transaction(
      lockRestaurant ? [lockRestaurant, saveWithPartnerships] : [saveWithPartnerships],
      { isolationLevel: "ReadCommitted" },
    );
    const [saved] = results[results.length - 1];
    if (!saved && lockRestaurant && results[0].length) {
      throw new OperatorError(400, "이 음식점에 속하지 않거나 이미 삭제된 제휴가 있어요.");
    }
    if (!saved) throw new OperatorError(404, "관리할 음식점을 찾지 못했어요.");
    return operatorResponse({ id: saved.id }, id ? 200 : 201);
  } catch (error) {
    return operatorFailure(error);
  }
}

export function POST(request: Request) { return save(request, false); }
export function PATCH(request: Request) { return save(request, true); }

export async function DELETE(request: Request) {
  try {
    const body = await readOperatorForm(request);
    const operator = await requireOperator();
    const id = restaurantId(body.id);
    const [deleted] = await database()`
      DELETE FROM operator_restaurants WHERE id = ${id} AND operator_id = ${operator.id} RETURNING id
    `;
    if (!deleted) throw new OperatorError(404, "관리할 음식점을 찾지 못했어요.");
    return operatorResponse({ id: deleted.id });
  } catch (error) {
    return operatorFailure(error);
  }
}
