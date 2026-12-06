"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { journalApi, journalRequest } from "./client-api";
import { useJournalFeed } from "./journal-feed";
import { journalDate, journalOwnerPath, type JournalRole, type JournalSummary } from "./model";
import styles from "./journal.module.css";

export function DeleteJournalButton({ id, role, onDeleted }: { id: string; role: JournalRole; onDeleted: () => void }) {
  const removing = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function remove() {
    if (removing.current || !window.confirm("이 저널을 삭제할까요?")) return;
    removing.current = true;
    setPending(true);
    setError("");
    try {
      await journalRequest(`${journalApi}/${id}?role=${role}`, { method: "DELETE" });
      onDeleted();
    } catch (error) {
      setError(error instanceof Error ? error.message : "저널을 삭제하지 못했어요.");
    } finally {
      removing.current = false;
      setPending(false);
    }
  }
  return <>
    <button type="button" className="filter-chip" disabled={pending} onClick={() => void remove()}>{pending ? "삭제 중…" : "삭제"}</button>
    {error && <span role="alert" className={styles.error}>{error}</span>}
  </>;
}

export function MineJournal({ role }: { role: JournalRole }) {
  const { data, error, loading, load, removeLocal } = useJournalFeed(`${journalApi}/mine?role=${role}`);
  const groups = new Map<string, { name: string; posts: JournalSummary[] }>();
  for (const post of data?.posts ?? []) {
    const key = role === "consumer" ? "all" : post.restaurantId ?? "detached";
    if (!groups.has(key)) groups.set(key, { name: post.restaurantName ?? "음식점 연결 해제", posts: [] });
    groups.get(key).posts.push(post);
  }

  return <section className={styles.section} aria-labelledby="mine-journal">
    <div className={styles.heading}>
      <h2 id="mine-journal">{role === "consumer" ? "내가 작성한 저널" : "우리 가게 저널"}</h2>
      <Link className="filter-chip" href="/food-journal/new">저널 작성</Link>
    </div>
    {loading && <p role="status">내 저널을 불러오는 중이에요…</p>}
    {error && <div className={styles.actions}><p role="alert" className={styles.error}>{error}</p>
      <button className="filter-chip" type="button" onClick={load}>다시 시도</button></div>}
    {!loading && !error && data?.posts.length === 0 && <p>아직 작성한 저널이 없어요.</p>}
    {[...groups].map(([key, group]) => <div key={key}>
      {role === "operator" && <h3 className={styles.groupTitle}>{group.name}</h3>}
      <ul className={styles.accountList}>{group.posts.map((post) => {
        const visible = Boolean(post.restaurantId && post.publishedAt && Date.parse(post.publishedAt) <= Date.now());
        return <li key={post.id}>
          <strong>{post.title}</strong>
          <p className={styles.meta}>{post.category} · {journalDate(post.publishedAt ?? post.createdAt)}</p>
          {!visible && <p className={styles.help}>{post.restaurantId ? "비공개" : "비공개 · 음식점 연결이 해제됐어요."}</p>}
          <div className={styles.actions}>
            <Link className="filter-chip" href={visible ? `/food-journal/${post.id}` : journalOwnerPath(post.id, role, true)}>조회</Link>
            <Link className="filter-chip" href={journalOwnerPath(post.id, role)}>{post.restaurantId ? "수정" : "음식점 다시 연결"}</Link>
            <DeleteJournalButton id={post.id} role={role} onDeleted={() => removeLocal(post.id)} />
          </div>
        </li>;
      })}</ul>
    </div>)}
    {!error && data?.nextCursor && <div><button className="filter-chip" type="button" disabled={loading} onClick={load}>더 보기</button></div>}
  </section>;
}
