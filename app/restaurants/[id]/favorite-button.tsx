"use client";

import { useEffect, useRef, useState } from "react";
import { sessionChanged, useConsumer } from "../../consumer/consumer-state";
import styles from "./detail.module.css";

export function FavoriteButton({ restaurantId, name }: { restaurantId: string; name: string }) {
  const { consumer, pending, refresh, setFavorite } = useConsumer();
  const { status } = consumer;
  const favorite = status === "ready" && consumer.restaurantIds.includes(restaurantId);
  const saving = pending.has(restaurantId);
  const [message, setMessage] = useState("");
  const wantsFavorite = useRef(false);
  const resumeAfterLogin = useRef(false);

  function guideToLogin() {
    wantsFavorite.current = true;
    setMessage("로그인 후 이용할 수 있습니다.");
    const section = document.getElementById("visit-reviews-section");
    const email = section?.querySelector<HTMLInputElement>('input[name="email"]');
    (email ?? section)?.focus();
  }

  async function save(next: boolean) {
    setMessage("");
    const result = await setFavorite(restaurantId, next);
    if (result === "guest") guideToLogin();
    if (result === "error") setMessage("즐겨찾기 저장에 실패했습니다. 다시 시도해 주세요.");
    if (result === "saved") setMessage(next ? "즐겨찾기에 추가했습니다." : "즐겨찾기에서 삭제했습니다.");
  }

  useEffect(() => {
    function sessionUpdated(event: Event) {
      resumeAfterLogin.current = Boolean((event as CustomEvent<boolean>).detail) && wantsFavorite.current;
      wantsFavorite.current = false;
      setMessage("");
    }
    function otherTabUpdated(event: StorageEvent) {
      if (event.key !== sessionChanged) return;
      wantsFavorite.current = false;
      resumeAfterLogin.current = false;
      setMessage("");
    }
    window.addEventListener(sessionChanged, sessionUpdated);
    window.addEventListener("storage", otherTabUpdated);
    return () => {
      window.removeEventListener(sessionChanged, sessionUpdated);
      window.removeEventListener("storage", otherTabUpdated);
    };
  }, []);

  useEffect(() => {
    if (status !== "ready" || !resumeAfterLogin.current) return;
    resumeAfterLogin.current = false;
    if (favorite) setMessage("이미 즐겨찾기에 저장한 음식점입니다.");
    else void save(true);
  }, [status, favorite]);

  return <>
    <div className={styles.heroTitle}>
      <h1>{name}</h1>
      <button type="button" className={styles.favorite} aria-label="즐겨찾기" aria-pressed={favorite}
        disabled={status === "loading" || saving} aria-busy={status === "loading" || saving}
        onClick={() => {
          if (status === "guest") guideToLogin();
          else if (status === "error") refresh();
          else void save(!favorite);
        }}>
        <span aria-hidden="true">{favorite ? "★" : "☆"}</span>
      </button>
    </div>
    <p className={styles.favoriteMessage} role="status">{status === "error" ? "즐겨찾기 정보를 불러오지 못했습니다." : message}</p>
  </>;
}
