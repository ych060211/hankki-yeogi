"use client";

import { useEffect, useRef, useState } from "react";
import { loadKakaoMaps, position } from "../../kakao-map";
import styles from "./detail.module.css";

const key = process.env.NEXT_PUBLIC_KAKAO_JS_KEY?.trim();

export function RestaurantMap({ name, lat, lng }: { name: string; lat: number; lng: number }) {
  const element = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(key ? "loading" : "error");

  useEffect(() => {
    const node = element.current;
    if (!key || !node) return;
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
    }).catch(() => { if (active) setStatus("error"); });
    return () => { active = false; cleanup?.(); };
  }, [name, lat, lng]);

  return <div className={styles.map}>
    <div className={styles.mapCanvas} ref={element} aria-label={`${name} 위치 지도`} />
    {status !== "ready" && <p className={styles.mapStatus} role="status">
      {status === "loading" ? "지도를 불러오는 중이에요." : "지도를 불러오지 못했어요. 아래 카카오맵 링크에서 위치를 확인할 수 있어요."}
    </p>}
  </div>;
}
