"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { categories, categoryIcons, notifyRestaurantsChanged } from "../restaurants";
import { MineJournal } from "../food-journal/journal-management";
import { clearJournalAccountDrafts, notifyOperatorJournalSession } from "../food-journal/journal-drafts";
import { accountReturnPath, preferAccount } from "../login/return-path";
import { isCalendarDate, partnershipFields, type Partnership } from "../partnerships";
import { PartnershipEditor, type PartnershipDraft, type PartnershipEditorState } from "./partnership-editor";
import styles from "./operator.module.css";

const fields = [
  { key: "name", label: "음식점 이름", max: 80 },
  { key: "address", label: "주소", max: 100, placeholder: "건물번호를 포함한 도로명 주소" },
  { key: "menu", label: "대표 메뉴", max: 80 },
  { key: "hours", label: "영업시간", max: 120, placeholder: "예: 11:00–21:00" },
  { key: "closedDays", label: "휴무일", max: 80, placeholder: "예: 매주 월요일 또는 연중무휴" },
] as const;

const empty = { name: "", address: "", category: "", menu: "", price: "", hours: "", closedDays: "", features: "", atmosphere: "", priceRange: "", promotion: "" };
type Form = typeof empty;
type Restaurant = Omit<Form, "price"> & { id: string; price: number; latitude: number; longitude: number };
type Notice = { text: string; error?: boolean };
const won = new Intl.NumberFormat("ko-KR");
const emptyPartnerships: PartnershipEditorState = { status: "ready", enabled: false, rows: [], originalCount: 0, dirty: false };

async function api<T>(path: string, method = "GET", data?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/operator/${path}`, {
    method, signal,
    ...(data && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error ?? "요청에 실패했어요. 잠시 후 다시 시도해 주세요.");
  return result as T;
}

export default function OperatorPage() {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>();
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [restaurants, setRestaurants] = useState<Restaurant[]>();
  const [form, setForm] = useState<Form>(empty);
  const [editing, setEditing] = useState<string>();
  const [pending, setPending] = useState(false);
  const [promotionApproved, setPromotionApproved] = useState(false);
  const [notice, setNotice] = useState<Notice>();
  const [listError, setListError] = useState("");
  const [addressMatch, setAddressMatch] = useState("");
  const [returnTo, setReturnTo] = useState<string>();
  const [partnerships, setPartnerships] = useState<PartnershipEditorState>(emptyPartnerships);
  const partnershipRead = useRef<AbortController>(null);
  const draftId = useRef(0);
  const saving = useRef(false);

  const report = (error: unknown) => setNotice({ text: error instanceof Error ? error.message : "요청에 실패했어요.", error: true });

  async function refresh() {
    setListError("");
    try {
      setRestaurants((await api<{ restaurants: Restaurant[] }>("restaurants")).restaurants);
    } catch (error) {
      setListError(error instanceof Error ? error.message : "음식점 목록을 불러오지 못했어요.");
    }
  }

  useEffect(() => {
    let active = true;
    setReturnTo(accountReturnPath(new URLSearchParams(window.location.search).get("returnTo")));
    api<{ email: string | null }>("session").then((session) => {
      if (!active) return;
      setEmail(session.email);
      if (session.email) void refresh();
    }).catch((error: unknown) => {
      if (!active) return;
      setEmail(null);
      report(error);
    });
    return () => { active = false; partnershipRead.current?.abort(); };
  }, []);

  useEffect(() => {
    if (email && window.location.hash === "#restaurant-editor") {
      document.getElementById("restaurant-editor")?.scrollIntoView();
    }
  }, [email]);

  async function run(task: () => Promise<void>) {
    setPending(true);
    setNotice(undefined);
    try { await task(); }
    catch (error) { report(error); }
    finally { setPending(false); }
  }

  function authenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void run(async () => {
      const session = await api<{ email: string }>("session", "POST", {
        action: authMode, email: values.get("email"), password: values.get("password"),
      });
      setEmail(session.email);
      preferAccount("operator");
      notifyOperatorJournalSession();
      setNotice({ text: authMode === "login" ? "로그인했어요." : "운영자 계정을 만들었어요." });
      const destination = accountReturnPath(new URLSearchParams(window.location.search).get("returnTo"));
      if (destination) {
        router.replace(destination);
        return;
      }
      await refresh();
    });
  }

  function reset() {
    partnershipRead.current?.abort();
    setPartnerships(emptyPartnerships);
    setEditing(undefined);
    setForm(empty);
    setPromotionApproved(false);
    setAddressMatch("");
  }

  function newPartnership(): PartnershipDraft {
    return { key: `draft-${++draftId.current}`, organizationName: "", benefit: "", eligibilityConditions: "", startsOn: "", endsOn: "" };
  }

  async function loadPartnerships(id: string) {
    partnershipRead.current?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    partnershipRead.current = controller;
    setPartnerships({ status: "loading" });
    try {
      const data = await api<{ partnerships: Partnership[] }>(`restaurants/${id}/partnerships`, "GET", undefined, signal);
      if (!Array.isArray(data?.partnerships) || data.partnerships.some((item) => !item?.id)) throw new Error();
      if (signal.aborted) return;
      const rows = data.partnerships.map((row) => ({ ...row, key: row.id }));
      setPartnerships({ status: "ready", enabled: rows.length > 0, rows, originalCount: rows.length, dirty: false });
    } catch {
      if (!signal.aborted) setPartnerships({ status: "error" });
    }
  }

  function checkAddress() {
    void run(async () => {
      const result = await api<{ address?: string; lat: number; lng: number }>("address", "POST", { address: form.address });
      setAddressMatch(result.address ?? form.address);
    });
  }

  function generatePromotion() {
    if (!form.name.trim() || !form.menu.trim() || !form.price.trim()) {
      setNotice({ text: "AI 소개문을 생성하려면 음식점 이름, 대표 메뉴, 가격을 입력해 주세요.", error: true });
      return;
    }
    const { name, menu, price, priceRange, atmosphere, features } = form;
    void run(async () => {
      const { promotion } = await api<{ promotion: string }>("promotion", "POST", {
        name, menu, price: Number(price), priceRange, atmosphere, features,
      });
      setForm((current) => ({ ...current, promotion }));
      setPromotionApproved(false);
      setNotice({ text: "AI 초안을 만들었어요. 내용을 검토한 뒤 공개를 승인하고 저장해 주세요." });
    });
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || pending) return;
    let submitted: Partnership[] | undefined;
    if (partnerships.status === "ready" && partnerships.dirty) {
      submitted = partnerships.enabled ? partnerships.rows.map(({ id, organizationName, benefit, eligibilityConditions, startsOn, endsOn }) =>
        ({ id, organizationName: organizationName.trim(), benefit: benefit.trim(), eligibilityConditions: eligibilityConditions.trim(), startsOn, endsOn })) : [];

      for (const [index, row] of submitted.entries()) {
        for (const key of Object.keys(partnershipFields) as (keyof typeof partnershipFields)[]) {
          const { label, max } = partnershipFields[key];
          if (!row[key] || row[key].length > max) {
            return report(new Error(`제휴 ${index + 1}의 ${label}을(를) 1~${max}자 이내로 입력해 주세요.`));
          }
        }
        if (!isCalendarDate(row.startsOn) || !isCalendarDate(row.endsOn) || row.endsOn < row.startsOn) {
          return report(new Error(`제휴 ${index + 1}의 시작일과 종료일을 확인해 주세요. 종료일은 시작일보다 빠를 수 없어요.`));
        }
      }
      if (!submitted.length && partnerships.originalCount > 0 &&
        !window.confirm("저장하면 기존 제휴 정보가 모두 삭제됩니다. 계속할까요?")) return;
    }

    saving.current = true;
    void run(async () => {
      await api("restaurants", editing ? "PATCH" : "POST", {
        ...form, id: editing, price: Number(form.price), promotionApproved,
        ...(submitted !== undefined && { partnerships: submitted }),
      });
      notifyRestaurantsChanged();
      setNotice({ text: editing ? "음식점 정보를 수정했어요." : "음식점을 등록했어요." });
      reset();
      await refresh();
    }).finally(() => { saving.current = false; });
  }

  function remove(restaurant: Restaurant) {
    if (!window.confirm(`${restaurant.name}을(를) 삭제할까요?`)) return;
    void run(async () => {
      await api("restaurants", "DELETE", { id: restaurant.id });
      notifyRestaurantsChanged();
      if (editing === restaurant.id) reset();
      setNotice({ text: "음식점을 삭제했어요." });
      await refresh();
    });
  }

  return (
    <>
      <header className="site-header">
        <div className="wrap brand"><Link className={styles.home} href="/">한끼, 여기</Link></div>
      </header>
      <main className={`wrap ${styles.main}`}>
        <div className={styles.heading}>
          <div><h1>음식점 등록·관리</h1>{email && <p>{email}</p>}</div>
          <div className={styles.actions}>
            <Link className="filter-chip" href="/login">계정 유형 선택</Link>
            {returnTo && email && <Link className="filter-chip" href={returnTo} onClick={() => preferAccount("operator")}>{returnTo.startsWith("/food-journal/") ? "저널 작성 화면으로 돌아가기" : "둘러보기로 돌아가기"}</Link>}
            {email && <button type="button" disabled={pending} onClick={() => void run(async () => {
              const session = await api<{ accountId: string | null }>("session", "POST", { action: "logout" });
              clearJournalAccountDrafts("operator", session.accountId);
              notifyOperatorJournalSession();
              setEmail(null);
              setRestaurants(undefined);
              setListError("");
              reset();
              setNotice({ text: "로그아웃했어요." });
            })}>로그아웃</button>}
          </div>
        </div>
        {notice && <p className={styles.notice} role={notice.error ? "alert" : "status"} data-error={notice.error}>{notice.text}</p>}
        {email === undefined ? <p role="status">로그인 상태를 확인하는 중이에요…</p> : email === null ? (
          <form className={`${styles.card} ${styles.auth}`} onSubmit={authenticate}>
            <h2>{authMode === "login" ? "운영자 로그인" : "운영자 계정 만들기"}</h2>
            <label>이메일<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
            <label>비밀번호<input name="password" type="password" autoComplete={authMode === "login" ? "current-password" : "new-password"} required minLength={12} maxLength={128} /></label>
            <div className={styles.actions}>
              <button className={styles.primary} disabled={pending}>{authMode === "login" ? "로그인" : "계정 만들기"}</button>
              <button type="button" disabled={pending} onClick={() => { setAuthMode(authMode === "login" ? "register" : "login"); setNotice(undefined); }}>
                {authMode === "login" ? "운영자 회원가입" : "로그인으로 돌아가기"}
              </button>
            </div>
          </form>
        ) : (
          <div className={styles.grid}>
            <form id="restaurant-editor" className={styles.card} onSubmit={save}>
              <h2>{editing ? "음식점 수정" : "음식점 등록"}</h2>
              <fieldset disabled={pending} className={styles.fields}>
                {fields.map((field) => (
                  <div key={field.key}>
                    <label>{field.label}<input value={form[field.key]} required maxLength={field.max} placeholder={"placeholder" in field ? field.placeholder : undefined}
                      onChange={(event) => {
                        setForm({ ...form, [field.key]: event.target.value });
                        if (field.key === "address") setAddressMatch("");
                      }} /></label>
                    {field.key === "address" && <>
                      <button className={styles.addressButton} type="button" disabled={!form.address.trim()} onClick={checkAddress}>카카오 주소 확인</button>
                      {addressMatch && <p className={styles.match} role="status">검색된 주소 · {addressMatch}</p>}
                    </>}
                  </div>
                ))}
                <fieldset className={styles.categoryGroup}>
                  <legend>음식 카테고리</legend>
                  <div className={styles.categoryOptions}>
                    {categories.map((category) => (
                      <label key={category} className={styles.categoryOption}>
                        <input className="visually-hidden" type="radio" name="category" value={category} required
                          checked={form.category === category} onChange={() => setForm({ ...form, category })} />
                        <span className="filter-chip"><span aria-hidden="true">{categoryIcons[category]}</span> {category}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <label>가격 (원)<input type="number" min={0} max={10000000} step={1} required value={form.price}
                  onChange={(event) => setForm({ ...form, price: event.target.value })} /></label>
                <label>주요 특징 (선택)<textarea maxLength={500} rows={3} value={form.features}
                  onChange={(event) => setForm({ ...form, features: event.target.value })} /></label>
                <label>가격대 (선택)<input maxLength={80} value={form.priceRange} placeholder="예: 8,000~15,000원"
                  onChange={(event) => setForm({ ...form, priceRange: event.target.value })} /></label>
                <label>분위기 (선택)<input maxLength={120} value={form.atmosphere} placeholder="예: 조용하고 아늑한 분위기"
                  onChange={(event) => setForm({ ...form, atmosphere: event.target.value })} /></label>
                <section className={styles.promotion} aria-labelledby="promotion-heading">
                  <div className={styles.promotionHeader}>
                    <h3 id="promotion-heading">홍보 소개문</h3>
                    <button className={styles.generateButton} type="button" onClick={generatePromotion}>
                      {form.promotion.trim() ? "AI 소개문 다시 생성" : "AI 소개문 생성"}
                    </button>
                  </div>
                  <label>소개문 편집<textarea aria-describedby="promotion-help" rows={4} maxLength={600} value={form.promotion}
                    onChange={(event) => {
                      setForm({ ...form, promotion: event.target.value });
                      setPromotionApproved(false);
                    }} /></label>
                  <label className={styles.approval}><input type="checkbox" checked={promotionApproved}
                    onChange={(event) => setPromotionApproved(event.target.checked)} />
                    <span>이 소개문을 공개하도록 승인합니다</span>
                  </label>
                  <p id="promotion-help">승인하고 저장한 문구만 공개됩니다. 기존 소개문을 내리려면 편집창을 비우고 승인한 뒤 저장하세요.</p>
                </section>
                <PartnershipEditor state={partnerships} onChange={setPartnerships}
                  onRetry={() => { if (editing) void loadPartnerships(editing); }} newRow={newPartnership} />
                <div className={styles.actions}>
                  <button className={styles.primary}>{editing ? "수정 저장" : "음식점 등록"}</button>
                  {editing && <button type="button" onClick={reset}>수정 취소</button>}
                </div>
              </fieldset>
            </form>
            <section className={styles.card} aria-labelledby="owned-restaurants">
              <h2 id="owned-restaurants">내 음식점 {restaurants && <small>{restaurants.length}곳</small>}</h2>
              {listError && <p role="alert">{listError} <button type="button" onClick={() => void refresh()}>다시 불러오기</button></p>}
              {!listError && !restaurants && <p role="status">목록을 불러오는 중이에요…</p>}
              {!listError && restaurants?.length === 0 && <p>등록한 음식점이 없어요.</p>}
              {restaurants?.map((restaurant) => (
                <article className={styles.restaurant} key={restaurant.id}>
                  <h3>{restaurant.name}</h3>
                  <p>{restaurant.category} · {restaurant.address}</p>
                  <p>{restaurant.menu} · {won.format(restaurant.price)}원</p>
                  <p>{restaurant.hours} · 휴무 {restaurant.closedDays}</p>
                  {restaurant.features && <p>{restaurant.features}</p>}
                  <div className={styles.actions}>
                    <button type="button" disabled={pending} onClick={() => {
                      const { name, address, category, menu, price, hours, closedDays, features, atmosphere, priceRange, promotion } = restaurant;
                      setEditing(restaurant.id);
                      void loadPartnerships(restaurant.id);
                      setForm({ name, address, category, menu, price: String(price), hours, closedDays, features, atmosphere, priceRange, promotion });
                      setPromotionApproved(false);
                      setAddressMatch("");
                      setNotice(undefined);
                      document.getElementById("restaurant-editor")?.scrollIntoView({ block: "start" });
                    }}>수정</button>
                    <button type="button" disabled={pending} onClick={() => remove(restaurant)}>삭제</button>
                  </div>
                </article>
              ))}
            </section>
          </div>
        )}
        {email && <MineJournal role="operator" />}
      </main>
    </>
  );
}
