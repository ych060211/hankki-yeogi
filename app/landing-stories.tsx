"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useJournalFeed } from "./food-journal/journal-feed";
import { journalApi } from "./food-journal/client-api";
import { journalImageUrl, journalRoleLabels } from "./food-journal/model";
import styles from "./landing.module.css";

type Review = {
  id: string;
  restaurantId: string;
  restaurantName: string;
  nickname: string;
  rating: number;
  excerpt: string;
};

export function LatestReviewPreview() {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const response = await fetch("/api/restaurants/reviews", { signal });
        if (!response.ok) throw new Error();
        const { reviews }: { reviews: Review[] } = await response.json();
        if (!signal.aborted) {
          setReviews(reviews);
          setStatus("ready");
        }
      } catch {
        if (!signal.aborted) setStatus("error");
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt]);

  if (status === "loading") return <p role="status">방문 후기를 불러오는 중이에요…</p>;
  if (status === "error") return <p role="alert">방문 후기를 불러오지 못했어요.{" "}
    <button className="filter-chip" type="button" onClick={() => {
      setStatus("loading");
      setAttempt((value) => value + 1);
    }}>다시 시도</button></p>;
  if (!reviews.length) return <p>아직 등록된 방문 후기가 없어요.</p>;

  return <ul className={styles.reviewFeed} aria-label="최신 방문 후기">
    {reviews.map((review) => <li key={review.id}>
      <Link className={styles.reviewCard} href={`/restaurants/${review.restaurantId}`}>
        <div className={styles.reviewHeader}>
          <span className={styles.avatar} aria-hidden="true">{Array.from(review.nickname.trim())[0] || "?"}</span>
          <span className={styles.reviewer}><strong>{review.nickname}</strong><span>{review.restaurantName}</span></span>
          <span className={styles.rating} aria-label={`5점 만점에 ${review.rating}점`}><span aria-hidden="true">★</span> {review.rating}</span>
        </div>
        <p className={styles.reviewExcerpt}>{review.excerpt}</p>
      </Link>
    </li>)}
  </ul>;
}

export function LatestJournalPreview() {
  const { data, loading, error, load } = useJournalFeed(journalApi + "?limit=4");

  if (loading) return <p role="status">저널을 불러오는 중이에요…</p>;
  if (error) return <p role="alert">저널을 불러오지 못했어요.{" "}
    <button className="filter-chip" type="button" onClick={load}>다시 시도</button></p>;
  if (!data?.posts.length) return <p>아직 등록된 공개 저널이 없어요.</p>;

  return <ul className={styles.journalFeed} aria-label="최신 푸드 저널">
    {data.posts.map((post) => {
      const cover = post.cover && journalImageUrl(post.cover.url);
      return <li key={post.id}>
        <Link className={styles.journalTile} href={`/food-journal/${post.id}`}>
          <div className={styles.journalCover}>
            {cover && post.cover ? <img src={cover} alt={post.cover.altText} width={post.cover.width} height={post.cover.height} loading="lazy" />
              : <span>대표 이미지 없음</span>}
          </div>
          <div className={styles.journalMeta}><span className={styles.journalRole} data-role={post.role}>{journalRoleLabels[post.role]}</span><span>{post.category}</span></div>
          <strong>{post.title}</strong>
        </Link>
      </li>;
    })}
  </ul>;
}
