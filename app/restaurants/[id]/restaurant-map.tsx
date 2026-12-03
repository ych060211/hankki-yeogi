"use client";

import { useEffect, useRef, useState } from "react";
import { getCurrentLocation } from "../../current-location";
import { loadKakaoMaps, position, type MapConnection } from "../../kakao-map";
import { isValidPoint, type Point } from "../../restaurants";
import styles from "./detail.module.css";

const key = process.env.NEXT_PUBLIC_KAKAO_JS_KEY?.trim();
const distanceFormat = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 2 });

type WalkingRoute = { distanceMeters: number; durationSeconds: number; path: Point[] };
type Directions =
  | { status: "idle" | "locating" | "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; origin: Point; route: WalkingRoute };

function describeRoute({ distanceMeters, durationSeconds }: WalkingRoute) {
  const minutes = Math.round(durationSeconds / 60);
  const duration = minutes === 0 ? "1분 미만" : `약 ${minutes}분`;
  const distance = distanceMeters < 1000
    ? `${distanceFormat.format(distanceMeters)}m`
    : `${distanceFormat.format(distanceMeters / 1000)}km`;
  return `도보 ${duration} · ${distance}`;
}

async function fetchWalkingRoute(origin: Point, destination: Point, signal: AbortSignal): Promise<WalkingRoute> {
  const timeout = AbortSignal.timeout(12000);
  let response: Response;
  let body: (Partial<WalkingRoute> & { error?: string }) | null;
  try {
    response = await fetch("/api/walking-route", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ origin, destination }),
      signal: AbortSignal.any([signal, timeout]),
    });
    body = await response.json().catch(() => null);
    timeout.throwIfAborted();
  } catch {
    if (timeout.aborted) throw new Error("도보 경로 조회 시간이 초과됐어요. 다시 시도해 주세요.");
    throw new Error("네트워크 연결을 확인한 뒤 도보 길찾기를 다시 시도해 주세요.");
  }
  if (!response.ok) {
    throw new Error(typeof body?.error === "string" ? body.error : "도보 경로 조회에 실패했어요. 다시 시도해 주세요.");
  }
  if (!body || !Number.isFinite(body.distanceMeters) || body.distanceMeters < 0
    || !Number.isFinite(body.durationSeconds) || body.durationSeconds < 0
    || !Array.isArray(body.path) || body.path.length < 2 || !body.path.every(isValidPoint)) {
    throw new Error("도보 경로를 표시할 수 없어요. 다시 시도해 주세요.");
  }
  return { distanceMeters: body.distanceMeters, durationSeconds: body.durationSeconds, path: body.path };
}

export function RestaurantMap({ name, lat, lng }: { name: string; lat: number; lng: number }) {
  const element = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController>(null);
  const [connection, setConnection] = useState<MapConnection>();
  const [status, setStatus] = useState<"loading" | "ready" | "error">(key ? "loading" : "error");
  const [directions, setDirections] = useState<Directions>({ status: "idle" });
  const hasDestination = isValidPoint({ lat, lng });
  const busy = directions.status === "locating" || directions.status === "loading";

  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    const node = element.current;
    if (!key || !node || !hasDestination) return;
    let active = true;
    let cleanup: (() => void) | undefined;
    loadKakaoMaps(key).then((maps) => {
      if (!active) return;
      const center = position(maps, { lat, lng });
      const map = new maps.Map(node, { center, level: 4 });
      const marker = new maps.Marker({ title: name, position: center });
      marker.setMap(map);
      const timer = window.setTimeout(() => setStatus("error"), 12000);
      const ready = () => { window.clearTimeout(timer); setStatus("ready"); };
      maps.event.addListener(map, "tilesloaded", ready);
      cleanup = () => {
        window.clearTimeout(timer);
        maps.event.removeListener(map, "tilesloaded", ready);
        marker.setMap(null);
        node.replaceChildren();
      };
      setConnection({ maps, map });
    }).catch(() => { if (active) setStatus("error"); });
    return () => { active = false; cleanup?.(); };
  }, [name, lat, lng, hasDestination]);

  useEffect(() => {
    if (!connection || directions.status !== "ready") return;
    const { map, maps } = connection;
    const origin = position(maps, directions.origin);
    const path = directions.route.path.map((point) => position(maps, point));
    const line = new maps.Polyline({ path, strokeWeight: 5, strokeColor: "#2563eb", strokeOpacity: 0.9 });
    const dot = document.createElement("div");
    dot.className = "map-location-dot";
    dot.setAttribute("aria-hidden", "true");
    const marker = new maps.CustomOverlay({ position: origin, content: dot, xAnchor: 0.5, yAnchor: 0.5, zIndex: 3 });
    const bounds = new maps.LatLngBounds();
    bounds.extend(origin);
    bounds.extend(position(maps, { lat, lng }));
    path.forEach((point) => bounds.extend(point));
    line.setMap(map);
    marker.setMap(map);
    map.setBounds(bounds);
    return () => {
      line.setMap(null);
      marker.setMap(null);
    };
  }, [connection, directions, lat, lng]);

  async function startDirections() {
    if (!hasDestination || request.current || directions.status === "ready") return;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setDirections({ status: "locating" });
    try {
      const { lat: originLat, lng: originLng } = await getCurrentLocation({ reuseRecent: true });
      if (signal.aborted) return;
      const origin = { lat: originLat, lng: originLng };
      setDirections({ status: "loading" });
      const route = await fetchWalkingRoute(origin, { lat, lng }, signal);
      if (!signal.aborted) setDirections({ status: "ready", origin, route });
    } catch (error) {
      if (!signal.aborted) {
        setDirections({ status: "error", message: error instanceof Error ? error.message : "도보 길찾기를 다시 시도해 주세요." });
      }
    } finally {
      if (request.current === controller) request.current = null;
    }
  }

  function endDirections() {
    request.current?.abort();
    request.current = null;
    setDirections({ status: "idle" });
    if (connection) {
      connection.map.setLevel(4);
      connection.map.setCenter(position(connection.maps, { lat, lng }));
    }
  }

  if (!hasDestination) return <p role="status">등록된 음식점 좌표가 없어 도보 길찾기를 사용할 수 없어요.</p>;

  return <>
    <div className={styles.map}>
      <div className={styles.mapCanvas} ref={element} aria-label={`${name} 위치 지도`} />
      {status !== "ready" && <p className={styles.mapStatus} role="status">
        {status === "loading" ? "지도를 불러오는 중이에요." : "지도를 불러오지 못했어요. 아래 카카오맵 링크에서 위치를 확인할 수 있어요."}
      </p>}
    </div>
    <div className={styles.actions}>
      {directions.status !== "ready" && <button className={styles.primary} type="button" disabled={busy} onClick={startDirections}>
        {directions.status === "error" ? "도보 길찾기 다시 시도" : "도보 길찾기"}
      </button>}
      {(busy || directions.status === "ready") && <button type="button" onClick={endDirections}>길찾기 종료</button>}
      <p role="status">
        {directions.status === "locating" && "현재 위치를 확인하는 중이에요…"}
        {directions.status === "loading" && "도보 경로를 찾는 중이에요…"}
        {directions.status === "ready" && <strong>{describeRoute(directions.route)}</strong>}
        {directions.status === "error" && directions.message}
      </p>
    </div>
  </>;
}
