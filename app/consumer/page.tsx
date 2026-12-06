"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { categoryIcons, type Restaurant } from "../restaurants";
import { MineJournal } from "../food-journal/journal-management";
import { accountReturnPath, preferAccount } from "../login/return-path";
import detail from "../restaurants/[id]/detail.module.css";
import { ConsumerAuthForm, consumerCredentials } from "./auth-form";
import { changeConsumerSession, useConsumer } from "./consumer-state";
import styles from "./consumer.module.css";

const price = new Intl.NumberFormat("ko-KR");

function SavedRestaurants({ ids }: { ids: string[] }) {
  const { pending, setFavorite } = useConsumer();
  const [catalog, setCatalog] = useState<Map<string, Restaurant>>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [notice, setNotice] = useState("");
  const hasFavorites = ids.length > 0;

  useEffect(() => {
    if (!hasFavorites || catalog) return;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      try {
        const response = await fetch("/api/restaurants", { cache: "no-store", signal });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!Array.isArray(data?.restaurants)) throw new Error();
        if (!signal.aborted) {
          setCatalog(new Map((data.restaurants as Restaurant[]).map((item) => [item.id, item])));
        }
      } catch {
        if (!signal.aborted) setError(true);
      }
    })();
    return () => controller.abort();
  }, [hasFavorites, catalog, retry]);

  async function remove(id: string) {
    setNotice("");
    const result = await setFavorite(id, false);
    if (result === "saved") setNotice("즐겨찾기에서 삭제했습니다.");
    if (result === "error") setNotice("즐겨찾기 해제에 실패했어요. 다시 시도해 주세요.");
  }

  return (
    <section className={detail.card} aria-labelledby="saved-restaurants">
      <div className={detail.row}>
        <h2 id="saved-restaurants">내가 저장한 음식점</h2>
        <p>{ids.length}곳</p>
      </div>
      {notice && <p role="status">{notice}</p>}
      {!hasFavorites ? <>
        <p>아직 즐겨찾기에 저장한 음식점이 없어요.</p>
        <div><Link className="filter-chip" href="/explore">음식점 탐색</Link></div>
      </> : error ? <div className={detail.actions}>
        <p role="alert">음식점 정보를 불러오지 못했어요.</p>
        <button type="button" onClick={() => { setError(false); setRetry((value) => value + 1); }}>다시 시도</button>
      </div> : !catalog ? <p role="status">음식점 정보를 불러오는 중이에요…</p> : (
        <ul className={styles.savedList}>
          {ids.map((id) => {
            const restaurant = catalog.get(id);
            return <li key={id} className={styles.savedRow}>
              {restaurant ? <Link className={styles.savedLink} href={`/restaurants/${id}`}>
                <span className="restaurant-icon" aria-hidden="true">{categoryIcons[restaurant.category]}</span>
                <span className="restaurant-info">
                  <strong>{restaurant.name}</strong>
                  <span className="detail">{restaurant.category} · {restaurant.address}</span>
                  <span>{restaurant.menu} · {price.format(restaurant.price)}원</span>
                </span>
              </Link> : <p>음식점 정보를 찾을 수 없어요.</p>}
              <button type="button" className={styles.removeFavorite}
                aria-label={`${restaurant?.name ?? "음식점"} 즐겨찾기 해제`}
                disabled={pending.has(id)} onClick={() => void remove(id)}>
                <span aria-hidden="true">★</span>
              </button>
            </li>;
          })}
        </ul>
      )}
    </section>
  );
}

export default function ConsumerPage() {
  const router = useRouter();
  const { consumer, refresh } = useConsumer();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [returnTo, setReturnTo] = useState<string>();

  useEffect(() => {
    setReturnTo(accountReturnPath(new URLSearchParams(window.location.search).get("returnTo")));
  }, []);

  async function authenticate(body: object) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError("");
    try {
      await changeConsumerSession(body);
      const destination = accountReturnPath(new URLSearchParams(window.location.search).get("returnTo"));
      if ("action" in body && body.action !== "logout") {
        preferAccount("consumer");
        if (destination) router.replace(destination);
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : "소비자 계정 요청에 실패했어요.");
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return <>
    <header className="site-header"><div className="wrap brand"><Link className={detail.brand} href="/">한끼, 여기</Link></div></header>
    <main className={`wrap ${detail.main} ${styles.page}`}>
      <nav className={detail.actions} aria-label="소비자 계정 탐색">
        <Link className={detail.back} href="/explore">음식점 탐색</Link>
        <Link className={detail.back} href="/login">계정 유형 선택</Link>
        {returnTo && consumer.status === "ready" && <Link className={detail.back} href={returnTo} onClick={() => preferAccount("consumer")}>{returnTo.startsWith("/food-journal/") ? "저널 작성 화면으로 돌아가기" : "둘러보기로 돌아가기"}</Link>}
      </nav>
      <h1>소비자 마이페이지</h1>
      {error && <p className={detail.notice} role="alert" data-error>{error}</p>}
      {consumer.status === "loading" && <p role="status">소비자 계정을 확인하는 중이에요…</p>}
      {consumer.status === "error" && <section className={detail.card}>
        <p role="alert">즐겨찾기 정보를 불러오지 못했어요.</p>
        <div><button type="button" onClick={() => refresh()}>다시 시도</button></div>
      </section>}
      {consumer.status === "guest" && <section className={detail.card} aria-labelledby="consumer-login">
        <h2 id="consumer-login">소비자 로그인</h2>
        <ConsumerAuthForm pending={pending} onModeChange={() => setError("")}
          onSubmit={(fields, register) => void authenticate(consumerCredentials(fields, register))} />
      </section>}
      {consumer.status === "ready" && <>
        <section className={detail.card} aria-labelledby="consumer-profile">
          <div className={detail.row}>
            <h2 id="consumer-profile">{consumer.nickname}님</h2>
            <button type="button" disabled={pending} onClick={() => void authenticate({ action: "logout" })}>로그아웃</button>
          </div>
        </section>
        <SavedRestaurants ids={consumer.restaurantIds} />
        <MineJournal role="consumer" />
      </>}
    </main>
  </>;
}
