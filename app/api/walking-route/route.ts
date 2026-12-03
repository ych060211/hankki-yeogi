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
const pendingRoutes = new Map<string, Promise<Response>>();
let quotaRetryAt = 0;

function json(body: object, status = 200, retryAfter?: number) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (retryAfter !== undefined) headers.set("Retry-After", String(retryAfter));
  return Response.json(body, { status, headers });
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
    const response = await fetch(url, {
      headers: { Authorization: `KakaoAK ${key}` },
      cache: "no-store",
      redirect: "error",
      signal,
    });

    if (response.status === 429) {
      quotaRetryAt = Date.now() + 30_000;
      return json({ error: "도보 경로 조회 한도를 초과했어요. 잠시 후 다시 시도해 주세요." }, 429, 30);
    }
    if (!response.ok) {
      return json({ error: "카카오 도보 경로 조회에 실패했어요." }, 502);
    }

    const body: KakaoWalkResponse = await response.json();
    if (noRouteStatuses.has(body?.status)) {
      return json({ error: "이 출발지와 도착지 사이의 도보 경로를 찾을 수 없어요." }, 422);
    }

    const { totalTime, totalDistance } = body?.route?.properties ?? {};
    const legs = body?.route?.legs;
    if ((body?.status !== undefined && body.status !== "OK")
      || !Number.isFinite(totalTime) || totalTime < 0
      || !Number.isFinite(totalDistance) || totalDistance < 0
      || !Array.isArray(legs)) {
      return json({ error: "카카오 도보 경로 응답 형식이 올바르지 않아요." }, 502);
    }

    const path: Point[] = [];
    for (const leg of legs) {
      for (const step of leg.steps ?? []) {
        for (const pair of step.path?.points ?? []) {
          const point = Array.isArray(pair) && pair.length === 2
            ? { lat: pair[1], lng: pair[0] }
            : null;
          if (!isPoint(point)) {
            return json({ error: "카카오 도보 경로 응답 형식이 올바르지 않아요." }, 502);
          }
          const previous = path[path.length - 1];
          if (previous?.lat !== point.lat || previous?.lng !== point.lng) path.push(point);
        }
      }
    }

    if (path.length === 0) {
      return json({ error: "이 출발지와 도착지 사이의 도보 경로를 찾을 수 없어요." }, 422);
    }
    return json({ distanceMeters: totalDistance, durationSeconds: totalTime, path });
  } catch {
    if (signal.aborted) {
      return json({ error: "도보 경로 조회 시간이 초과됐어요. 다시 시도해 주세요." }, 504);
    }
    return json({ error: "카카오 도보 경로 응답을 처리할 수 없어요." }, 502);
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

  const retryAfter = Math.ceil((quotaRetryAt - Date.now()) / 1000);
  if (retryAfter > 0) {
    return json({ error: "도보 경로 조회 한도를 초과했어요. 잠시 후 다시 시도해 주세요." }, 429, retryAfter);
  }

  const url = new URL("https://dapi.kakao.com/v2/routing/walk");
  url.search = new URLSearchParams({
    start_x: String(origin.lng),
    start_y: String(origin.lat),
    end_x: String(destination.lng),
    end_y: String(destination.lat),
  }).toString();

  // Share only in-flight lookups and release their coordinates on completion.
  const routeKey = url.search;
  const pending = pendingRoutes.get(routeKey) ?? lookupRoute(url, key).finally(() => {
    pendingRoutes.delete(routeKey);
  });
  pendingRoutes.set(routeKey, pending);
  return (await pending).clone();
}
