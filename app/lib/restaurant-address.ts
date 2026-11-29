import "server-only";

import { lookup } from "./kakao-local";
import { OperatorError } from "./operator";
import { serverEnv } from "./server-env";

export async function restaurantAddress(address: string) {
  const key = serverEnv("KAKAO_REST_API_KEY");
  if (!key) throw new OperatorError(503, "카카오 주소 검색을 사용하려면 KAKAO_REST_API_KEY를 설정해 주세요.");
  const match = await lookup("address", address, key, AbortSignal.timeout(8000)).catch(() => {
    throw new OperatorError(502, "카카오 주소 검색에 실패했어요. 잠시 후 다시 시도해 주세요.");
  });
  if (!match) throw new OperatorError(422, "주소를 찾지 못했어요. 건물번호를 포함한 도로명 주소를 입력해 주세요.");
  return match;
}
