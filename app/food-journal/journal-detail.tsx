"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { journalApi, JournalRequestError, journalRequest } from "./client-api";
import { DeleteJournalButton } from "./journal-management";
import { journalAccount, journalDate, journalImageUrl, journalLogin, journalOwnerPath, journalRoleLabels, type JournalDetailData, type JournalImage, type JournalRole } from "./model";
import styles from "./journal.module.css";

function ArticleImage({ image }: { image: JournalImage }) {
  const src = journalImageUrl(image.url);
  return src && <img className={styles.articleImage} src={src} alt={image.altText} width={image.width} height={image.height} />;
}

export function JournalDetail({ postId, ownerRole }: { postId: string; ownerRole?: JournalRole }) {
  const router = useRouter();
  const [post, setPost] = useState<JournalDetailData>();
  const [owner, setOwner] = useState(false);
  const [error, setError] = useState<Error>();
  const [retry, setRetry] = useState(0);
  const path = ownerRole ? `${journalApi}/mine/${postId}?role=${ownerRole}` : `${journalApi}/${postId}`;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setOwner(false);
    setPost(undefined);
    setError(undefined);
    void (async () => {
      try {
        const { post } = await journalRequest<{ post: JournalDetailData }>(path, { signal });
        if (signal.aborted) return;
        setPost(post);
        if (!ownerRole) await journalRequest(`${journalApi}/mine/${post.id}?role=${post.role}`, { signal }).catch(() => null)
          .then((result) => { if (result && !signal.aborted) setOwner(true); });
        else setOwner(true);
      } catch (error) {
        if (!signal.aborted) setError(error instanceof Error ? error : new Error("저널을 불러오지 못했어요."));
      }
    })();
    return () => controller.abort();
  }, [path, retry, ownerRole]);

  if (error) return <section className={styles.section}>
    <p role="alert">{error.message}</p>
    {error instanceof JournalRequestError && error.status === 401 && ownerRole
      ? <Link href={journalLogin(journalOwnerPath(postId, ownerRole))}>로그인</Link>
      : <div><button className="filter-chip" type="button" onClick={() => setRetry((current) => current + 1)}>다시 시도</button></div>}
  </section>;
  if (!post) return <p role="status">저널을 불러오는 중이에요…</p>;
  const images = [...post.images].sort((a, b) => a.position - b.position);
  const [cover, ...additional] = images;
  return <article className={`${styles.article} ${styles.section}`}>
    <header>
      <p className={styles.meta}><span>{post.category}</span><span className={styles.role}>{journalRoleLabels[post.role]}</span></p>
      <h1>{post.title}</h1>
      <p className={styles.meta}><span>{post.authorName}</span>
        {post.publishedAt && <time dateTime={post.publishedAt}>{journalDate(post.publishedAt)}</time>}
      </p>
    </header>
    {ownerRole && !post.restaurantId && <p>비공개 · 음식점 연결이 해제된 글입니다.</p>}
    {cover && <ArticleImage image={cover} />}
    <p className={styles.body}>{post.body}</p>
    {additional.length > 0 && <ul className={styles.gallery}>{additional.map((image) =>
      <li key={image.id}><ArticleImage image={image} /></li>)}</ul>}
    {post.restaurantId && <div className={styles.actions}>
      <span>{post.restaurantName}</span>
      <Link className="filter-chip" href={`/restaurants/${post.restaurantId}`}>음식점 상세 보기</Link>
    </div>}
    {owner && <div className={styles.actions}>
      <Link className="filter-chip" href={journalOwnerPath(post.id, post.role)}>{post.restaurantId ? "수정" : "음식점 다시 연결"}</Link>
      <DeleteJournalButton id={post.id} role={post.role} onDeleted={() => router.replace(journalAccount(post.role))} />
    </div>}
  </article>;
}
