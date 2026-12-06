"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { journalApi, journalRequest } from "./client-api";
import { journalCategories, journalDate, journalImageUrl, journalRoleLabels, type JournalPageData, type JournalSummary } from "./model";
import styles from "./journal.module.css";

export function useJournalFeed(path: string) {
  const [data, setData] = useState<JournalPageData>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const request = useRef<AbortController>(null);

  async function load(cursor?: string) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setLoading(true);
    setError("");
    try {
      const url = new URL(path, window.location.origin);
      if (cursor) url.searchParams.set("cursor", cursor);
      const page = await journalRequest<JournalPageData>(url.pathname + url.search, { signal });
      if (signal.aborted) return;
      setData((before) => ({ ...page, posts: cursor ? [...before.posts, ...page.posts.filter(
        (post) => !before.posts.some(({ id }) => id === post.id),
      )] : page.posts }));
    } catch (error) {
      if (!signal.aborted) setError(error instanceof Error ? error.message : "저널을 불러오지 못했어요.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    setData(undefined);
    void load();
    return () => { request.current?.abort(); request.current = null; };
  }, [path]);

  return {
    data, loading, error,
    load: () => void load(data?.nextCursor ?? undefined),
    removeLocal: (id: string) => setData((before) => before && ({ ...before, posts: before.posts.filter((post) => post.id !== id) })),
  };
}

function JournalCard({ post, compact }: { post: JournalSummary; compact: boolean }) {
  const cover = post.cover && journalImageUrl(post.cover.url);
  const Heading = compact ? "h3" : "h2";
  return <li className={styles.card}>
    <Link className={styles.cardLink} href={`/food-journal/${post.id}`}>
      {cover && <img className={styles.cardImage} src={cover} alt={post.cover.altText} width={post.cover.width} height={post.cover.height} loading="lazy" />}
      <div className={styles.cardBody}>
        <div className={styles.meta}><span>{post.category}</span><span className={styles.role}>{journalRoleLabels[post.role]}</span></div>
        <Heading>{post.title}</Heading>
        {!compact && post.excerpt && <p className={styles.excerpt}>{post.excerpt}</p>}
        {!compact && <div className={styles.meta}>
          <span>{post.restaurantName}</span><span>{post.authorName}</span>
          {post.publishedAt && <time dateTime={post.publishedAt}>{journalDate(post.publishedAt)}</time>}
        </div>}
      </div>
    </Link>
  </li>;
}

function PublicFeed({ query, compact = false }: { query: string; compact?: boolean }) {
  const { data, loading, error, load } = useJournalFeed(journalApi + "?" + query);
  return <>
    {data?.posts.length > 0 && <ul className={styles.cards}>
      {data.posts.map((post) => <JournalCard key={post.id} post={post} compact={compact} />)}
    </ul>}
    {loading && <p role="status">저널을 불러오는 중이에요…</p>}
    {error && <div className={styles.actions}><p role="alert" className={styles.error}>{error}</p>
      <button className="filter-chip" type="button" onClick={load}>다시 시도</button>
    </div>}
    {!loading && !error && data?.posts.length === 0 &&
      <p>{compact ? "이 음식점에 등록된 공개 저널이 없어요."
        : new URLSearchParams(query).has("q") || new URLSearchParams(query).has("category")
          ? "검색 조건에 맞는 저널이 없어요." : "아직 등록된 공개 저널이 없어요."}</p>}
    {!compact && !error && data?.nextCursor && <button className={`filter-chip ${styles.more}`}
      type="button" onClick={load} disabled={loading}>더 보기</button>}
  </>;
}

export function JournalDiscovery({ restaurantId }: { restaurantId?: string }) {
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [category, setCategory] = useState("");
  const params = new URLSearchParams();
  if (restaurantId) params.set("restaurantId", restaurantId);
  if (appliedSearch) params.set("q", appliedSearch);
  if (category) params.set("category", category);
  const query = params.toString();

  return <>
    {restaurantId && <div className={styles.actions}><p>선택한 음식점의 저널을 보고 있어요.</p>
      <Link href="/food-journal">모든 음식점 보기</Link>
    </div>}
    <form className={styles.search} onSubmit={(event) => { event.preventDefault(); setAppliedSearch(search.trim()); }}>
      <label htmlFor="journal-search" className="visually-hidden">저널 검색</label>
      <input id="journal-search" className={styles.field} type="search" value={search} maxLength={100}
        placeholder="제목·본문·음식점 이름 검색" onChange={(event) => setSearch(event.target.value)} />
      <button className="filter-chip" type="submit">검색</button>
    </form>
    <div className={styles.filters} role="group" aria-label="저널 카테고리">
      {["", ...journalCategories.consumer, ...journalCategories.operator].map((name) =>
        <button className="filter-chip" type="button" key={name} aria-pressed={category === name} onClick={() => setCategory(name)}>
          {name || "전체"}
        </button>)}
    </div>
    <PublicFeed key={query} query={query} />
  </>;
}

export function RestaurantJournal({ restaurantId }: { restaurantId: string }) {
  const params = new URLSearchParams({ restaurantId });
  return <section className={styles.section} aria-labelledby="restaurant-journal-title">
    <div className={styles.heading}>
      <h2 id="restaurant-journal-title">이 음식점의 푸드 저널</h2>
      <Link className="filter-chip" href={`/food-journal?${params}`}>관련 저널 전체 보기</Link>
    </div>
    <PublicFeed key={restaurantId} query={`${params}&limit=3`} compact />
  </section>;
}
