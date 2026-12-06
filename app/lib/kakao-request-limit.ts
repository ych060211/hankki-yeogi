import "server-only";

import { createHash } from "node:crypto";
import { currentConsumer } from "./consumer";
import { currentOperator } from "./operator";

const minute = 60_000;
const hour = minute * 60;
const callersMax = 1024;
type Route = "regions" | "walking";
type Counter = { count: number; resetsAt: number };
const limits = { regions: { account: 20, anonymous: 45 }, walking: { account: 10, anonymous: 25 } };
const stateKey = Symbol.for("hankki.kakao-request-limit");
type LimitState = {
  ingress: Counter;
  upstreamMinute: Counter;
  upstreamHour: Counter;
  cooldownUntil: number;
  callers: Record<Route, Map<string, Counter>>;
};
const processScope = globalThis as typeof globalThis & { [stateKey]?: LimitState };

function counter(): Counter {
  return { count: 0, resetsAt: 0 };
}

const state = processScope[stateKey] ??= {
  ingress: counter(), upstreamMinute: counter(), upstreamHour: counter(), cooldownUntil: 0,
  callers: { regions: new Map([["anonymous", counter()]]), walking: new Map([["anonymous", counter()]]) },
};

export class KakaoLimitError extends Error {
  readonly retryAfter: number;

  constructor(retryAfter: number, message: string) {
    super(message);
    this.retryAfter = retryAfter;
  }
}

function available(bucket: Counter, limit: number, duration: number, now: number) {
  if (bucket.resetsAt <= now) {
    bucket.count = 0;
    bucket.resetsAt = now + duration;
  }
  return bucket.count >= limit ? Math.ceil((bucket.resetsAt - now) / 1000) : 0;
}

function overloaded(seconds: number) {
  return new KakaoLimitError(seconds, "요청이 많아 카카오 지도 조회가 잠시 제한됐어요. 잠시 후 다시 시도해 주세요.");
}

async function verifiedCaller() {
  try {
    const consumer = await currentConsumer();
    if (consumer) return `consumer:${consumer.id}`;
    const operator = await currentOperator();
    if (operator) return `operator:${operator.id}`;
  } catch { /* Unverifiable requests share the anonymous budget. */ }
  return "anonymous";
}

export async function checkKakaoCaller(route: Route) {
  const enteredAt = Date.now();
  const wait = available(state.ingress, 300, minute, enteredAt);
  if (wait) throw overloaded(wait);
  state.ingress.count++;

  // Only the account verified against the existing session store is trusted.
  // Anonymous requests share one bucket instead of trusting forwarding headers.
  let caller = await verifiedCaller();
  const now = Date.now();
  const callers = state.callers[route];
  if (!callers.has(caller) && callers.size >= callersMax) {
    for (const [id, bucket] of callers) if (id !== "anonymous" && bucket.resetsAt <= now) callers.delete(id);
    if (callers.size >= callersMax) caller = "anonymous";
  }
  const bucket = callers.get(caller) ?? counter();
  const retry = available(bucket, limits[route][caller === "anonymous" ? "anonymous" : "account"], minute, now);
  callers.set(caller, bucket);
  if (retry) {
    throw new KakaoLimitError(retry, "요청이 너무 잦아요. 잠시 기다린 뒤 다시 시도해 주세요.");
  }
  bucket.count++;
}

function upstreamCooldown(value: string | null, now: number) {
  if (!value) return 30_000;
  const duration = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now;
  return Number.isFinite(duration) && duration > 0 ? Math.min(24 * hour, Math.max(1000, duration)) : 30_000;
}

export const limitedKakaoFetch: typeof fetch = async (input, init) => {
  const now = Date.now();
  const wait = Math.max(
    Math.ceil((state.cooldownUntil - now) / 1000),
    available(state.upstreamMinute, 90, minute, now),
    available(state.upstreamHour, 900, hour, now),
  );
  if (wait > 0) throw overloaded(wait);
  state.upstreamMinute.count++;
  state.upstreamHour.count++;

  const response = await fetch(input, { ...init, redirect: "error" });
  if (response.status === 429) {
    const receivedAt = Date.now();
    state.cooldownUntil = Math.max(state.cooldownUntil, receivedAt + upstreamCooldown(response.headers.get("Retry-After"), receivedAt));
    void response.body?.cancel().catch(() => undefined);
    throw overloaded(Math.ceil((state.cooldownUntil - receivedAt) / 1000));
  }
  return response;
};

export function kakaoLimitResponse(error: KakaoLimitError) {
  return Response.json({ error: error.message }, {
    status: 429, headers: { "Cache-Control": "no-store", "Retry-After": String(error.retryAfter) },
  });
}

export function createKakaoLookup<T>(ttl: number, cacheable: (value: T) => boolean) {
  const pending = new Map<string, Promise<T>>();
  const recent = new Map<string, { value: T; expiresAt: number; timer: ReturnType<typeof setTimeout> }>();
  return function lookupOnce(identity: string, lookup: () => Promise<T>) {
    const key = createHash("sha256").update(identity).digest("hex");
    const cached = recent.get(key);
    if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.value);
    const shared = pending.get(key);
    if (shared) return shared;
    if (pending.size >= 24) throw overloaded(1);

    const result = lookup().then((value) => {
      if (cacheable(value)) {
        const evicted = recent.has(key) ? key : recent.size >= 128 ? recent.keys().next().value : undefined;
        if (evicted !== undefined) {
          clearTimeout(recent.get(evicted)?.timer);
          recent.delete(evicted);
        }
        const timer = setTimeout(() => recent.delete(key), ttl);
        timer.unref();
        recent.set(key, { value, expiresAt: Date.now() + ttl, timer });
      }
      return value;
    }).finally(() => pending.delete(key));
    pending.set(key, result);
    return result;
  };
}
