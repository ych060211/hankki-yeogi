"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { sessionChanged } from "../consumer/consumer-state";
import { journalApi, JournalRequestError, journalRequest } from "./client-api";
import {
  journalDraftKey, journalLogoutKey, journalLogoutMarker, operatorJournalSessionChanged, readJournalDraft,
  removeJournalDraft, saveJournalDraft, type DraftAttachment, type DraftFields, type JournalSubmission, type StoredJournal,
} from "./journal-drafts";
import {
  journalAccount, journalCategories, journalImageUrl, journalLogin, journalOwnerPath, journalRole,
  journalRoleLabels, journalUuid, type JournalDetailData, type JournalRole,
} from "./model";
import styles from "./journal.module.css";

type RestaurantOption = { id: string; name: string; address: string };
type Attachment = DraftAttachment & { src?: string };
type Account = { role: JournalRole; id?: string; logoutMarker: string | null };
const maxBytes = 3_000_000;
const allRoles: JournalRole[] = ["consumer", "operator"];
const savedTime = new Intl.DateTimeFormat("ko-KR", { dateStyle: "short", timeStyle: "medium", timeZone: "Asia/Seoul" });

async function availableRole(role: JournalRole, signal: AbortSignal): Promise<Account | null> {
  const session = await journalRequest<{ nickname?: string; email?: string; accountId?: string }>(`/api/${role}/session`, { signal });
  if (!(role === "consumer" ? session.nickname : session.email)) return null;
  const id = journalUuid(session.accountId) ? session.accountId : undefined;
  return { role, id, logoutMarker: id ? journalLogoutMarker(journalLogoutKey(role, id)) : null };
}

export function JournalEditor({ postId, preferredRole }: { postId?: string; preferredRole?: JournalRole }) {
  const [accounts, setAccounts] = useState<Account[]>();
  const [role, setRole] = useState<JournalRole>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const returnPath = postId ? (preferredRole ? journalOwnerPath(postId, preferredRole) : `/food-journal/${postId}/edit`) : "/food-journal/new";
  useEffect(() => {
    let controller: AbortController;
    function refresh() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      setError("");
      void Promise.all(allRoles.map((role) => availableRole(role, signal))).then((results) => {
        if (signal.aborted) return;
        const allowed = results.filter((account): account is Account => account !== null);
        setAccounts(allowed);
        setRole((current) => {
          if (preferredRole) return allowed.some(({ role }) => role === preferredRole) ? preferredRole : undefined;
          if (current && allowed.some(({ role }) => role === current)) return current;
          return allowed.length === 1 ? allowed[0].role : undefined;
        });
      }).catch(() => { if (!signal.aborted) setError("로그인 상태를 확인하지 못했어요."); });
    }
    function sessionUpdated() { setAccounts(undefined); refresh(); }
    function storageUpdated(event: StorageEvent) {
      if (event.key === sessionChanged || event.key === operatorJournalSessionChanged || event.key?.endsWith(":logout")) sessionUpdated();
    }
    function pageRestored(event: PageTransitionEvent) { if (event.persisted) sessionUpdated(); }
    refresh();
    window.addEventListener(sessionChanged, sessionUpdated);
    window.addEventListener(operatorJournalSessionChanged, sessionUpdated);
    window.addEventListener("storage", storageUpdated);
    window.addEventListener("pageshow", pageRestored);
    return () => {
      controller.abort();
      window.removeEventListener(sessionChanged, sessionUpdated);
      window.removeEventListener(operatorJournalSessionChanged, sessionUpdated);
      window.removeEventListener("storage", storageUpdated);
      window.removeEventListener("pageshow", pageRestored);
    };
  }, [postId, preferredRole, retry]);
  const account = accounts?.find((entry) => entry.role === role);

  return <div className={styles.form}>
    <h1>{postId ? "저널 수정" : "저널 작성"}</h1>
    {error ? <div className={styles.actions}><p role="alert">{error}</p>
      <button className="filter-chip" type="button" onClick={() => setRetry((value) => value + 1)}>다시 시도</button></div>
    : !accounts ? <p role="status">로그인 상태를 확인하는 중이에요…</p>
    : !accounts.length || (preferredRole && !accounts.some(({ role }) => role === preferredRole)) ?
      <div className={styles.actions}>
        <p>저널을 작성하려면 로그인해 주세요.</p>
        <Link className="filter-chip" href={journalLogin(returnPath)}>로그인</Link>
      </div>
    : !account ? <label>작성자 유형
      <select className={styles.field} defaultValue="" onChange={(event) => setRole(journalRole(event.target.value))}>
        <option value="" disabled>작성자 유형을 선택해 주세요</option>
        {accounts.map(({ role }) => <option key={role} value={role}>{journalRoleLabels[role]}</option>)}
      </select>
    </label>
    : <EditorForm key={`${account.role}:${account.id}:${postId ?? "new"}`} account={account} postId={postId} />}
  </div>;
}

function EditorForm({ account, postId }: { account: Account; postId?: string }) {
  const { role, id: accountId, logoutMarker } = account;
  const router = useRouter();
  const [restaurants, setRestaurants] = useState<RestaurantOption[]>();
  const [draft, setDraft] = useState<DraftFields>({ restaurantId: "", title: "", category: "", body: "" });
  const [images, setImages] = useState<Attachment[]>([]);
  const [updatedAt, setUpdatedAt] = useState<string>();
  const [bootError, setBootError] = useState<Error>();
  const [bootVersion, setBootVersion] = useState(0);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [conflict, setConflict] = useState(false);
  const [retryFiles, setRetryFiles] = useState<File[]>([]);
  const [checkingPublication, setCheckingPublication] = useState(false);
  const [submitted, setSubmitted] = useState<JournalSubmission>();
  const [resumeEditing, setResumeEditing] = useState(false);
  const [offeredDraft, setOfferedDraft] = useState<StoredJournal>();
  const [savedAt, setSavedAt] = useState<number>();
  const [storageError, setStorageError] = useState(false);
  const [dirty, setDirty] = useState(false);
  const dirtyNow = useRef(false);
  const requestId = useRef<string | undefined>(undefined);
  const pending = useRef<JournalSubmission | undefined>(undefined);
  const running = useRef(false);
  const mounted = useRef(false);
  const roleQuery = `?role=${role}`;
  const editorPath = postId ? journalOwnerPath(postId, role) : "/food-journal/new";
  const backPath = postId ? journalAccount(role) : "/food-journal";
  const storageKey = accountId ? journalDraftKey(role, accountId, postId) : undefined;
  const logoutKey = accountId ? journalLogoutKey(role, accountId) : undefined;
  const latest = useRef({ draft, images, updatedAt });
  latest.current = { draft, images, updatedAt };

  const persist = useCallback(() => {
    if (!dirtyNow.current || !storageKey || !logoutKey) return;
    const { draft, images, updatedAt } = latest.current;
    const savedAt = Date.now();
    const saved = saveJournalDraft(storageKey, logoutKey, logoutMarker, {
      fields: draft,
      images: images.map(({ id, kind, altText, expiresAt }) => ({ id, kind, altText, expiresAt })),
      updatedAt, requestId: requestId.current, pending: pending.current, savedAt,
    });
    if (mounted.current) {
      setStorageError(!saved);
      if (saved) setSavedAt(savedAt);
    }
  }, [storageKey, logoutKey, logoutMarker]);

  function markDirty() {
    dirtyNow.current = true;
    setDirty(true);
  }

  function discardDraft() {
    dirtyNow.current = false;
    setDirty(false);
    pending.current = undefined;
    requestId.current = undefined;
    setOfferedDraft(undefined);
    setSavedAt(undefined);
    if (storageKey) removeJournalDraft(storageKey);
  }

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (storageKey) setOfferedDraft(readJournalDraft(storageKey));
  }, [storageKey]);

  useEffect(() => {
    if (!dirty || offeredDraft) return;
    const timeout = window.setTimeout(persist, 700);
    return () => window.clearTimeout(timeout);
  }, [dirty, draft, images, updatedAt, offeredDraft, persist]);

  useEffect(() => {
    function beforeUnload(event: BeforeUnloadEvent) {
      if (!dirtyNow.current) return;
      persist();
      event.preventDefault();
      event.returnValue = true;
    }
    function beforeLink(event: MouseEvent) {
      if (!dirtyNow.current || event.defaultPrevented || event.button !== 0 || event.metaKey ||
        event.ctrlKey || event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
      const link = event.target.closest("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.target && link.target !== "_self" ||
        link.download || link.href === window.location.href) return;
      if (!window.confirm("작성 중인 내용이 있어요. 이 화면을 나갈까요?")) {
        event.preventDefault();
        event.stopPropagation();
      } else {
        persist();
      }
    }
    window.addEventListener("beforeunload", beforeUnload);
    window.addEventListener("pagehide", persist);
    document.addEventListener("click", beforeLink, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      window.removeEventListener("pagehide", persist);
      document.removeEventListener("click", beforeLink, true);
      persist();
    };
  }, [persist]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setBootError(undefined);
    setRestaurants(undefined);
    const catalog = role === "operator" ? "/api/operator/restaurants" : "/api/restaurants";
    void Promise.all([
      journalRequest<{ restaurants: RestaurantOption[] }>(catalog, { signal }),
      postId ? journalRequest<{ post: JournalDetailData }>(`${journalApi}/mine/${postId}${roleQuery}`, { signal }) : null,
    ]).then(([{ restaurants }, result]) => {
      if (signal.aborted) return;
      setRestaurants(restaurants);
      if (result) {
        const { post } = result;
        setDraft({ restaurantId: post.restaurantId ?? "", title: post.title, category: post.category, body: post.body });
        setUpdatedAt(post.updatedAt);
        setImages([...post.images].sort((a, b) => a.position - b.position).map((image) => ({
          id: image.id, kind: "image", altText: image.altText, src: journalImageUrl(image.url),
        })));
      }
    }).catch((error) => {
      if (!signal.aborted) setBootError(error instanceof Error ? error : new Error("편집 정보를 불러오지 못했어요."));
    });
    return () => controller.abort();
  }, [postId, role, roleQuery, bootVersion]);

  function change<K extends keyof DraftFields>(key: K, value: DraftFields[K]) {
    markDirty();
    setDraft((before) => ({ ...before, [key]: value }));
  }

  async function run(label: string, task: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(label);
    setNotice("");
    try { await task(); }
    catch (error) { setNotice(error instanceof Error ? error.message : "요청을 처리하지 못했어요."); }
    finally { running.current = false; setBusy(""); }
  }

  function uploadPath(id: string) { return `${journalApi}/uploads/${id}${roleQuery}`; }

  function restoreDraft(stored: StoredJournal) {
    void run("임시저장 내용을 확인하는 중이에요…", async () => {
      const verified = await Promise.all(stored.images.map(async (image): Promise<Attachment | null> => {
        if (image.kind === "image") {
          const original = images.find((current) => current.kind === "image" && current.id === image.id);
          return original ? { ...original, altText: image.altText } : null;
        }
        const response = await fetch(uploadPath(image.id), { method: "HEAD", cache: "no-store" });
        if (response.status === 404) return null;
        if (!response.ok) throw new Error("임시 이미지 상태를 확인하지 못했어요. 다시 복원해 주세요.");
        const expiresAt = response.headers.get("X-Upload-Expires-At");
        if (!expiresAt || !Number.isFinite(Date.parse(expiresAt))) {
          throw new Error("임시 이미지 만료 시각을 확인하지 못했어요. 다시 복원해 주세요.");
        }
        return Date.parse(expiresAt) > Date.now() ? { ...image, src: uploadPath(image.id), expiresAt } : null;
      }));
      if (!mounted.current) return;
      const restored = verified.filter((image) => image !== null);
      setDraft(stored.fields);
      setImages(restored);
      if (postId) {
        setConflict(stored.updatedAt !== updatedAt);
        setUpdatedAt(stored.updatedAt);
      }
      requestId.current = stored.requestId;
      pending.current = stored.pending;
      setSubmitted(stored.pending);
      setCheckingPublication(Boolean(stored.pending));
      setSavedAt(stored.savedAt);
      setOfferedDraft(undefined);
      markDirty();
      if (restored.length !== stored.images.length) setNotice("만료되었거나 확인할 수 없는 사진은 복원하지 않았어요. 필요한 사진을 다시 첨부해 주세요.");
    });
  }

  async function cancelImage(id: string) {
    try {
      await journalRequest(uploadPath(id), { method: "DELETE" });
    } catch (error) {
      if (!(error instanceof JournalRequestError && error.status === 404)) throw error;
    }
  }

  async function clearUploads() {
    const temporary = images.filter(({ kind }) => kind === "upload");
    const results = await Promise.allSettled(temporary.map(({ id }) => cancelImage(id)));
    const removed = new Set(temporary.filter((_, index) => results[index].status === "fulfilled").map(({ id }) => id));
    setImages((before) => before.filter(({ id }) => !removed.has(id)));
    if (removed.size !== temporary.length) throw new Error("일부 임시 이미지를 취소하지 못했어요. 다시 시도해 주세요.");
  }

  function uploadFiles(files: File[]) {
    void run("이미지를 업로드하는 중이에요…", async () => {
      if (images.length + files.length > 5) throw new Error("대표 이미지 1장과 추가 이미지 4장까지 첨부할 수 있어요.");
      setRetryFiles([]);
      const failed: File[] = [];
      let message = "";
      for (const file of files) {
        const supported = file.type ? ["image/jpeg", "image/png", "image/webp"].includes(file.type)
          : /\.(?:jpe?g|png|webp)$/i.test(file.name);
        if (file.size > maxBytes || !supported) {
          message = "3,000,000바이트 이하의 JPEG, PNG, WebP 파일만 선택해 주세요.";
          continue;
        }
        try {
          const form = new FormData();
          form.append("file", file);
          const { upload } = await journalRequest<{ upload: { id: string; expiresAt: string } }>(
            `${journalApi}/uploads${roleQuery}`, { method: "POST", body: form },
          );
          markDirty();
          setImages((before) => [...before, { id: upload.id, kind: "upload", altText: "", expiresAt: upload.expiresAt, src: uploadPath(upload.id) }]);
        } catch (error) {
          failed.push(file);
          message = error instanceof Error ? error.message : "이미지 업로드에 실패했어요.";
        }
      }
      setRetryFiles(failed);
      if (message) setNotice(`${message} 파일을 확인한 뒤 다시 시도해 주세요.`);
    });
  }

  function moveImage(index: number, target: number) {
    markDirty();
    setImages((before) => {
      const after = [...before];
      const [item] = after.splice(index, 1);
      after.splice(target, 0, item);
      return after;
    });
  }

  function complete(id: string) {
    if (mounted.current) {
      discardDraft();
      router.replace(`/food-journal/${id}`);
    } else if (storageKey && logoutKey && journalLogoutMarker(logoutKey) === logoutMarker) {
      const stored = readJournalDraft(storageKey);
      if ((!postId && stored?.requestId === id) ||
        (postId && stored?.pending && JSON.stringify(stored.pending) === JSON.stringify(pending.current))) {
        removeJournalDraft(storageKey);
      }
    }
  }

  async function submit(payload: JournalSubmission) {
    await run(postId ? "수정 내용을 저장하는 중이에요…" : "저널을 발행하는 중이에요…", async () => {
      setConflict(false);
      let assignedId = requestId.current;
      if (!postId) {
        assignedId ??= crypto.randomUUID();
        requestId.current = assignedId;
      }
      markDirty();
      pending.current = payload;
      persist();
      try {
        const saved = await journalRequest<{ id: string }>(
          `${journalApi}${postId ? `/${postId}` : ""}${roleQuery}`,
          { method: postId ? "PATCH" : "POST", headers: {
            "Content-Type": "application/json", ...(!postId && { "Idempotency-Key": assignedId }),
          }, body: JSON.stringify(payload) },
        );
        if (saved.id !== (postId ?? assignedId)) throw new Error("저장 응답을 확인하지 못했어요.");
        complete(saved.id);
      } catch (error) {
        const ambiguous = !(error instanceof JournalRequestError) || error.status >= 500;
        if (ambiguous) {
          setSubmitted(payload);
          setCheckingPublication(true);
          throw new Error(postId ? "수정 결과를 확인하지 못했어요. 서버에 저장된 글을 확인해 주세요."
            : "발행 결과를 확인하지 못했어요. 같은 요청의 상태를 확인하거나 다시 시도해 주세요.");
        }
        setCheckingPublication(false);
        setSubmitted(undefined);
        setResumeEditing(false);
        pending.current = undefined;
        persist();
        if (error.status === 409 && postId) {
          const latest = await journalRequest<{ post: JournalDetailData }>(`${journalApi}/mine/${postId}${roleQuery}`).catch(() => null);
          setConflict(Boolean(latest && latest.post.updatedAt !== updatedAt));
        }
        throw error;
      }
    });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (checkingPublication || running.current) return;
    if (!images.length) { setNotice("대표 이미지를 한 장 첨부해 주세요."); return; }
    if (images.some(({ expiresAt }) => expiresAt && Date.parse(expiresAt) <= Date.now())) {
      setNotice("만료된 임시 이미지가 있어요. 삭제하고 다시 첨부해 주세요.");
      return;
    }
    void submit({ ...draft, updatedAt, images: images.map(({ id, kind, altText }) =>
      ({ ...(kind === "image" ? { imageId: id } : { uploadId: id }), altText })) });
  }

  function checkPublication() {
    const id = postId ?? requestId.current;
    if (!id) return;
    void run("저장 상태를 확인하는 중이에요…", async () => {
      try {
        const { post } = await journalRequest<{ post: JournalDetailData }>(`${journalApi}/mine/${id}${roleQuery}`);
        if (postId) {
          const sameVersion = post.updatedAt === updatedAt;
          setNotice(sameVersion ? "아직 수정이 반영되지 않았어요. 같은 내용으로 다시 시도할 수 있어요."
            : "서버에 다른 버전이 있어요. 입력 내용은 유지했습니다. 저장된 글을 확인해 주세요.");
          if (!sameVersion) setConflict(true);
          pending.current = undefined;
          persist();
          setCheckingPublication(false);
        } else complete(post.id);
      } catch (error) {
        if (!(error instanceof JournalRequestError && error.status === 404) || postId) throw error;
        setNotice("아직 발행된 글을 찾지 못했어요. 같은 요청 ID로 다시 시도할 수 있어요.");
        setResumeEditing(true);
        if (!submitted) setCheckingPublication(false);
      }
    });
  }

  if (bootError) return <div>
    <p role="alert" className={styles.error}>{bootError.message}</p>
    {bootError instanceof JournalRequestError && bootError.status === 401
      ? <Link href={journalLogin(editorPath)}>로그인</Link>
      : <button className="filter-chip" type="button" onClick={() => setBootVersion((value) => value + 1)}>다시 시도</button>}
  </div>;
  if (!restaurants) return <p role="status">편집 정보를 불러오는 중이에요…</p>;

  return <form className={styles.form} onSubmit={onSubmit}>
    <p>작성자 유형 · {journalRoleLabels[role]}</p>
    {offeredDraft && <div className={styles.section}>
      <p>이전에 임시저장한 글이 있어요. {savedTime.format(offeredDraft.savedAt)}</p>
      {offeredDraft.pending && <p>저장 결과가 확인되지 않은 요청이 있어요. 먼저 복원해 상태를 확인해 주세요.</p>}
      <div className={styles.actions}>
        <button className="filter-chip" type="button" disabled={Boolean(busy)} onClick={() => restoreDraft(offeredDraft)}>임시저장 복원</button>
        <button className="filter-chip" type="button" disabled={Boolean(busy) || Boolean(offeredDraft.pending)}
          onClick={() => { if (window.confirm("임시저장 내용을 삭제할까요?")) discardDraft(); }}>임시저장 삭제</button>
      </div>
    </div>}
    {checkingPublication && <div className={styles.section}>
      <p>{postId ? "수정 결과 확인이 필요해요." : "발행 결과 확인이 필요해요."}</p>
      <div className={styles.actions}>
        <button className="filter-chip" type="button" disabled={Boolean(busy)} onClick={checkPublication}>저장 상태 확인</button>
        {!postId && submitted && <button className="filter-chip" type="button" disabled={Boolean(busy)}
          onClick={() => void submit(submitted)}>같은 요청 다시 시도</button>}
        {!postId && resumeEditing && <button className="filter-chip" type="button" disabled={Boolean(busy)}
          onClick={() => {
            pending.current = undefined;
            setSubmitted(undefined);
            setCheckingPublication(false);
            setResumeEditing(false);
            persist();
          }}>같은 요청 ID로 입력 수정</button>}
        <Link href={backPath}>목록으로 이동</Link>
      </div>
    </div>}
    <fieldset disabled={Boolean(busy) || checkingPublication || Boolean(offeredDraft)}>
      <label>관련 음식점
        <select className={styles.field} value={draft.restaurantId} required onChange={(event) => change("restaurantId", event.target.value)}>
          <option value="">음식점을 선택해 주세요</option>
          {restaurants.map(({ id, name, address }) => <option key={id} value={id}>{name} · {address}</option>)}
        </select>
      </label>
      {!restaurants.length && <p className={styles.help}>연결할 수 있는 음식점이 없어요.</p>}
      {postId && !draft.restaurantId && <p className={styles.help}>다시 공개하려면 음식점을 연결해 주세요.</p>}
      <label>카테고리
        <select className={styles.field} value={draft.category} required onChange={(event) => change("category", event.target.value)}>
          <option value="">카테고리를 선택해 주세요</option>
          {journalCategories[role].map((item) => <option key={item}>{item}</option>)}
        </select>
      </label>
      <label>제목<input className={styles.field} required maxLength={120} value={draft.title} onChange={(event) => change("title", event.target.value)} /></label>
      <label>사진 첨부
        <input className={styles.field} type="file" multiple accept="image/jpeg,image/png,image/webp" aria-describedby="journal-image-help"
          disabled={images.length >= 5} onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            if (files.length) uploadFiles(files);
          }} />
      </label>
      <p className={styles.help} id="journal-image-help">
        대표 이미지 1장, 추가 최대 4장. JPEG·PNG·WebP, 장당 3,000,000바이트 이하. 임시 이미지는 24시간 후 만료되며 계정당 15분에 8회까지 업로드할 수 있어요.
      </p>
      {retryFiles.length > 0 && <div><button className="filter-chip" type="button" onClick={() => uploadFiles(retryFiles)}>실패한 업로드 다시 시도</button></div>}
      {images.length > 0 && <ol className={styles.attachments}>
        {images.map((image, index) => <li key={image.id}>
          {image.src && <img className={styles.thumbnail} src={image.src} alt={image.altText} />}
          <div className={styles.thumbnailActions}>
            <strong>{index === 0 ? "대표 이미지" : `추가 이미지 ${index}`}</strong>
            {image.expiresAt && Date.parse(image.expiresAt) <= Date.now() && <span>업로드 만료</span>}
            <label>대체 텍스트<input className={styles.field} value={image.altText} maxLength={250}
              onChange={(event) => {
                const altText = event.target.value;
                markDirty();
                setImages((before) => before.map((item) => item.id === image.id ? { ...item, altText } : item));
              }} /></label>
            <div className={styles.actions}>
              {index > 0 && <button className="filter-chip" type="button" onClick={() => moveImage(index, 0)}>대표로 지정</button>}
              {index > 0 && <button className="filter-chip" type="button" onClick={() => moveImage(index, index - 1)}>앞으로</button>}
              {index < images.length - 1 && <button className="filter-chip" type="button" onClick={() => moveImage(index, index + 1)}>뒤로</button>}
              <button className="filter-chip" type="button" onClick={() => void run("이미지를 제거하는 중이에요…", async () => {
                if (image.kind === "upload") await cancelImage(image.id);
                markDirty();
                setImages((before) => before.filter((item) => item.id !== image.id));
              })}>사진 삭제</button>
            </div>
          </div>
        </li>)}
      </ol>}
      <label>본문<textarea className={styles.field} required rows={12} maxLength={20_000} value={draft.body} onChange={(event) => change("body", event.target.value)} /></label>
      <div className={styles.actions}>
        <button className={`filter-chip ${styles.primary}`} type="submit" disabled={!restaurants.length || conflict}>{postId ? "수정 저장" : "저널 발행"}</button>
        <button className="filter-chip" type="button" onClick={() => void run("임시 이미지를 취소하는 중이에요…", async () => {
          if (!window.confirm("작성을 취소할까요? 입력한 내용과 이 화면에서 올린 임시 이미지가 삭제됩니다.")) return;
          await clearUploads();
          discardDraft();
          router.push(backPath);
        })}>작성 취소</button>
      </div>
    </fieldset>
    {busy && <p role="status">{busy}</p>}
    {savedAt && !offeredDraft && <p className={styles.help}>마지막 임시저장 · <time dateTime={new Date(savedAt).toISOString()}>{savedTime.format(savedAt)}</time></p>}
    {storageError && <p className={styles.help}>이 브라우저에서 임시저장할 수 없어요. 이 화면에서 계속 작성할 수 있어요.</p>}
    {notice && <p className={styles.error} role="alert">{notice}</p>}
    {conflict && postId && <div className={styles.actions}>
      <Link href={journalOwnerPath(postId, role, true)} target="_blank">서버에 저장된 글 확인</Link>
      <button className="filter-chip" type="button" disabled={Boolean(busy)} onClick={() => void run("최근 버전을 불러오는 중이에요…", async () => {
        if (!window.confirm("현재 입력을 버리고 서버에 저장된 최신 버전을 불러올까요?")) return;
        await clearUploads();
        discardDraft();
        setConflict(false);
        setBootVersion((value) => value + 1);
      })}>최신 버전 불러오기</button>
    </div>}
  </form>;
}
