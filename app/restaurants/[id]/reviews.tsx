"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import styles from "./detail.module.css";

type Review = { id: string; nickname: string; rating: number; body: string; createdAt: string; mine: boolean };
type ReviewFeed = { count: number; average: number | null; reviews: Review[]; nickname: string | null };
const date = new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeZone: "Asia/Seoul" });

async function api<T>(path: string, method = "GET", body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, {
    method, cache: "no-store", signal,
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? "요청을 처리하지 못했어요.");
  return data as T;
}

export function Reviews({ id }: { id: string }) {
  const path = `/api/restaurants/${id}/reviews`;
  const [feed, setFeed] = useState<ReviewFeed>();
  const [loadingError, setLoadingError] = useState("");
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const [pending, setPending] = useState(false);
  const [register, setRegister] = useState(false);
  const [editing, setEditing] = useState<Review>();
  const [rating, setRating] = useState("5");
  const [body, setBody] = useState("");
  const inFlight = useRef(false);
  const mine = feed?.reviews.find((review) => review.mine);

  async function refresh(signal?: AbortSignal) {
    try {
      const next = await api<ReviewFeed>(path, "GET", undefined, signal);
      if (!signal?.aborted) {
        setFeed(next);
        setLoadingError("");
      }
    } catch (error) {
      if (!signal?.aborted) setLoadingError(error instanceof Error ? error.message : "후기를 불러오지 못했어요.");
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [path]);

  async function run(task: () => Promise<string>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setNotice(undefined);
    try {
      const text = await task();
      setNotice({ text });
      await refresh();
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : "요청을 처리하지 못했어요.", error: true });
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  function authenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void run(async () => {
      await api("/api/consumer/session", "POST", {
        action: register ? "register" : "login", nickname: fields.get("nickname"),
        email: fields.get("email"), password: fields.get("password"),
      });
      return register ? "소비자 계정을 만들었어요." : "로그인했어요.";
    });
  }

  function clearEditor() {
    setEditing(undefined);
    setRating("5");
    setBody("");
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(async () => {
      await api(path, editing ? "PATCH" : "POST", { id: editing?.id, rating: Number(rating), body });
      clearEditor();
      return editing ? "후기를 수정했어요." : "후기를 등록했어요.";
    });
  }

  return (
    <section className={styles.card} aria-labelledby="visit-reviews">
      <div className={styles.row}>
        <h2 id="visit-reviews">방문 후기</h2>
        {feed && <p>{feed.average === null ? "아직 별점이 없어요" : `★ ${feed.average.toFixed(1)} / 5`} · {feed.count}개</p>}
      </div>
      {loadingError && <p role="alert">{loadingError} <button type="button" onClick={() => void refresh()}>다시 불러오기</button></p>}
      {notice && <p className={styles.notice} role={notice.error ? "alert" : "status"} data-error={notice.error}>{notice.text}</p>}
      {!feed && !loadingError && <p role="status">후기를 불러오는 중이에요.</p>}
      {feed && !loadingError && (feed.nickname ? (
        <>
          <div className={styles.row}>
            <p>{feed.nickname}님</p>
            <button type="button" disabled={pending} onClick={() => void run(async () => {
              await api("/api/consumer/session", "POST", { action: "logout" });
              clearEditor();
              return "로그아웃했어요.";
            })}>로그아웃</button>
          </div>
          {(!mine || editing) && <form className={styles.form} onSubmit={save} aria-label={editing ? "후기 수정" : "후기 작성"}>
            <label>별점<select value={rating} onChange={(event) => setRating(event.target.value)} disabled={pending}>
              {[5, 4, 3, 2, 1].map((value) => <option value={value} key={value}>{value}점</option>)}
            </select></label>
            <label>방문 후기<textarea value={body} onChange={(event) => setBody(event.target.value)} disabled={pending} required maxLength={1000} rows={4} /></label>
            <div className={styles.actions}>
              <button className={styles.primary} disabled={pending}>{editing ? "수정 저장" : "후기 등록"}</button>
              {editing && <button type="button" onClick={clearEditor} disabled={pending}>수정 취소</button>}
            </div>
          </form>}
        </>
      ) : (
        <form className={styles.form} onSubmit={authenticate} aria-label={register ? "소비자 회원가입" : "소비자 로그인"}>
          <p>방문 후기를 작성하려면 소비자 계정으로 로그인해 주세요.</p>
          {register && <label>공개 닉네임<input name="nickname" required minLength={2} maxLength={30} /></label>}
          <label>이메일<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
          <label>비밀번호<input name="password" type="password" autoComplete={register ? "new-password" : "current-password"} required minLength={12} maxLength={128} /></label>
          <div className={styles.actions}>
            <button className={styles.primary} disabled={pending}>{register ? "계정 만들기" : "소비자 로그인"}</button>
            <button type="button" disabled={pending} onClick={() => { setRegister(!register); setNotice(undefined); }}>
              {register ? "로그인으로 돌아가기" : "소비자 회원가입"}
            </button>
          </div>
        </form>
      ))}
      {feed?.reviews.length === 0 && <p>등록된 방문 후기가 없어요.</p>}
      {feed?.reviews.map((review) => <article className={styles.review} key={review.id}>
        <div className={styles.row}>
          <strong>{review.nickname} · ★ {review.rating}/5</strong>
          <time dateTime={review.createdAt}>{date.format(new Date(review.createdAt))}</time>
        </div>
        <p>{review.body}</p>
        {review.mine && !loadingError && <div className={styles.actions}>
          <button type="button" disabled={pending} onClick={() => {
            setEditing(review); setRating(String(review.rating)); setBody(review.body); setNotice(undefined);
          }}>후기 수정</button>
          <button type="button" disabled={pending} onClick={() => {
            if (!window.confirm("이 방문 후기를 삭제할까요?")) return;
            void run(async () => {
              await api(path, "DELETE", { id: review.id });
              clearEditor();
              return "후기를 삭제했어요.";
            });
          }}>후기 삭제</button>
        </div>}
      </article>)}
    </section>
  );
}
