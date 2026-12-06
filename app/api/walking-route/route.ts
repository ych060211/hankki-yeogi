import { checkKakaoCaller, createKakaoLookup, KakaoLimitError, kakaoLimitResponse, limitedKakaoFetch } from "../../lib/kakao-request-limit";
import { serverEnv } from "../../lib/server-env";
import type { Point } from "../../restaurants";

type KakaoWalkResponse = {
  status?: string;
  route?: {
    properties?: { totalDistance?: number; totalTime?: number };
    legs?: Array<{ steps?: Array<{ path?: { points?: unknown[] } }> }>;
  };
};

const noRouteStatuses = new Set([
  "SAME_POINT",
  "START_LINK_NOT_FOUND",
  "END_LINK_NOT_FOUND",
  "TOO_MANY_SEARCH_LINK",
  "TOO_FAR_AWAY",
  "ROUTE_RESULT_NOT_FOUND",
]);
export const runtime = "nodejs";
const lookupOnce = createKakaoLookup<Awaited<ReturnType<typeof lookupRoute>>>(8_000, ({ status }) => status === 200);

function result(body: object, status = 200) {
  return { body, status };
}

function json(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function isPoint(value: unknown): value is Point {
  if (!value || typeof value !== "object") return false;
  const { lat, lng } = value as Partial<Point>;
  return typeof lat === "number" && lat >= -90 && lat <= 90
    && typeof lng === "number" && lng >= -180 && lng <= 180;
}

async function lookupRoute(url: URL, key: string) {
  const signal = AbortSignal.timeout(8000);
  try {
    const response = await limitedKakaoFetch(url, {
      headers: { Authorization: `KakaoAK ${key}` },
      cache: "no-store",
      redirect: "error",
      signal,
    });

    if (!response.ok) {
      return result({ error: "카카오 도보 경로 조회에 실패했어요." }, 502);
    }

    const body: KakaoWalkResponse = await response.json();
    if (noRouteStatuses.has(body?.status)) {
      return result({ error: "이 출발지와 도착지 사이의 도보 경로를 찾을 수 없어요." }, 422);
    }

    const { totalTime, totalDistance } = body?.route?.properties ?? {};
    const legs = body?.route?.legs;
    if ((body?.status !== undefined && body.status !== "OK")
      || !Number.isFinite(totalTime) || totalTime < 0
      || !Number.isFinite(totalDistance) || totalDistance < 0
      || !Array.isArray(legs)) {
      return result({ error: "카카오 도보 경로 응답 형식이 올바르지 않아요." }, 502);
    }

    const path: Point[] = [];
    for (const leg of legs) {
      for (const step of leg.steps ?? []) {
        for (const pair of step.path?.points ?? []) {
          const point = Array.isArray(pair) && pair.length === 2
            ? { lat: pair[1], lng: pair[0] }
            : null;
          if (!isPoint(point)) {
            return result({ error: "카카오 도보 경로 응답 형식이 올바르지 않아요." }, 502);
          }
          const previous = path[path.length - 1];
          if (previous?.lat !== point.lat || previous?.lng !== point.lng) path.push(point);
        }
      }
    }

    if (path.length === 0) {
      return result({ error: "이 출발지와 도착지 사이의 도보 경로를 찾을 수 없어요." }, 422);
    }
    return result({ distanceMeters: totalDistance, durationSeconds: totalTime, path });
  } catch (error) {
    if (error instanceof KakaoLimitError) throw error;
    if (signal.aborted) {
      return result({ error: "도보 경로 조회 시간이 초과됐어요. 다시 시도해 주세요." }, 504);
    }
    return result({ error: "카카오 도보 경로 응답을 처리할 수 없어요." }, 502);
  }
}

export async function POST(request: Request) {
  const body: { origin?: unknown; destination?: unknown } | null =
    await request.json().catch(() => null);
  const { origin, destination } = body ?? {};
  if (!isPoint(origin) || !isPoint(destination)) {
    return json({ error: "출발지와 도착지의 위도와 경도를 유효한 숫자로 입력해 주세요." }, 400);
  }
  if (origin.lat === destination.lat && origin.lng === destination.lng) {
    return json({ error: "출발지와 도착지를 다르게 입력해 주세요." }, 422);
  }

  const key = serverEnv("KAKAO_REST_API_KEY");
  if (!key) {
    return json({ error: "도보 경로 조회 서비스 설정이 필요해요." }, 503);
  }

  const url = new URL("https://dapi.kakao.com/v2/routing/walk");
  url.search = new URLSearchParams({
    start_x: String(origin.lng),
    start_y: String(origin.lat),
    end_x: String(destination.lng),
    end_y: String(destination.lat),
  }).toString();

  try {
    await checkKakaoCaller("walking");
    const { body, status } = await lookupOnce(url.search, () => lookupRoute(url, key));
    return json(body, status);
  } catch (error) {
    if (error instanceof KakaoLimitError) return kakaoLimitResponse(error);
    return json({ error: "카카오 도보 경로 조회에 실패했어요." }, 502);
  }
}
