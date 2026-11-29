import { OperatorError, operatorFailure, operatorResponse, readOperatorForm, requireOperator } from "../../../lib/operator";
import { restaurantAddress } from "../../../lib/restaurant-address";

export async function POST(request: Request) {
  try {
    const body = await readOperatorForm(request);
    await requireOperator();
    const address = typeof body.address === "string" ? body.address.trim() : "";
    if (!address || address.length > 100) throw new OperatorError(400, "주소를 1~100자로 입력해 주세요.");
    return operatorResponse(await restaurantAddress(address));
  } catch (error) {
    return operatorFailure(error);
  }
}
