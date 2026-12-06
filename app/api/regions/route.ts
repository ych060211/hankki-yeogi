import { lookup } from "../../lib/kakao-local";
import { checkKakaoCaller, createKakaoLookup, KakaoLimitError, kakaoLimitResponse, limitedKakaoFetch } from "../../lib/kakao-request-limit";
import { serverEnv } from "../../lib/server-env";

export const runtime = "nodejs";
const lookupOnce = createKakaoLookup<Awaited<ReturnType<typeof lookup>>>(45_000, () => true);

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const query = params.get("query")?.trim();
  if (!query || query.length > 100) {
    return Response.json({ error: "지역 검색어는 1~100자로 입력해 주세요." }, { status: 400 });
  }

  const key = serverEnv("KAKAO_REST_API_KEY");
  if (!key) {
    return Response.json({ error: "지역 검색 서비스 설정이 필요해요." }, { status: 503 });
  }

  try {
    await checkKakaoCaller("regions");
    const addressOnly = params.get("addressOnly") === "1";
    const point = await lookupOnce(JSON.stringify([query, addressOnly]), async () => {
      const signal = AbortSignal.timeout(8000);
      const address = await lookup("address", query, key, signal, limitedKakaoFetch);
      return address ?? (addressOnly ? null : await lookup("keyword", query, key, signal, limitedKakaoFetch));
    });
    return Response.json({ point: point ? { lat: point.lat, lng: point.lng } : null }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof KakaoLimitError) return kakaoLimitResponse(error);
    return Response.json({ error: "카카오 지역 검색에 실패했어요. 잠시 후 다시 시도해 주세요." }, { status: 502 });
  }
}
