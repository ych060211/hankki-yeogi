"use client";

import { maxPartnerships, partnershipFields, type Partnership } from "../partnerships";
import styles from "./operator.module.css";

export type PartnershipDraft = Partnership & { key: string };
export type PartnershipEditorState =
  | { status: "loading" | "error" }
  | { status: "ready"; enabled: boolean; rows: PartnershipDraft[]; originalCount: number; dirty: boolean };

export function PartnershipEditor({ state, onChange, onRetry, newRow }: {
  state: PartnershipEditorState;
  onChange: (state: PartnershipEditorState) => void;
  onRetry: () => void;
  newRow: () => PartnershipDraft;
}) {
  function updateRow(key: string, field: keyof Omit<Partnership, "id">, value: string) {
    if (state.status !== "ready") return;
    onChange({ ...state, dirty: true, rows: state.rows.map((row) => row.key === key ? { ...row, [field]: value } : row) });
  }

  return <section className={styles.promotion} aria-labelledby="partnership-heading">
    <h3 id="partnership-heading">제휴 정보</h3>
    {state.status === "loading" && <p role="status">제휴 정보를 불러오는 중이에요. 기본 정보만 저장할 수 있어요.</p>}
    {state.status === "error" && <>
      <p role="alert">제휴 정보를 불러오지 못했어요. 음식점 기본 정보만 저장하면 기존 제휴는 유지됩니다.</p>
      <div><button type="button" onClick={onRetry}>제휴 정보 다시 불러오기</button></div>
    </>}
    {state.status === "ready" && <>
      <label>제휴 여부
        <select value={state.enabled ? "yes" : "no"} onChange={(event) => {
          const enabled = event.target.value === "yes";
          onChange({ ...state, enabled, dirty: true, rows: enabled && !state.rows.length ? [newRow()] : state.rows });
        }}>
          <option value="no">제휴 없음</option>
          <option value="yes">제휴 있음</option>
        </select>
      </label>
      {!state.enabled && state.originalCount > 0 && <p>이 상태로 저장하면 기존 제휴 정보 전체가 삭제됩니다.</p>}
      {state.enabled && <>
        {state.rows.map((row, index) => <fieldset className={styles.partnershipRow} key={row.key}>
          <legend>제휴 {index + 1}</legend>
          <label>{partnershipFields.organizationName.label}
            <input required maxLength={partnershipFields.organizationName.max} value={row.organizationName}
              onChange={(event) => updateRow(row.key, "organizationName", event.target.value)} />
          </label>
          <label>{partnershipFields.benefit.label}
            <textarea required maxLength={partnershipFields.benefit.max} rows={3} value={row.benefit}
              onChange={(event) => updateRow(row.key, "benefit", event.target.value)} />
          </label>
          <label>{partnershipFields.eligibilityConditions.label}
            <textarea required maxLength={partnershipFields.eligibilityConditions.max} rows={3} value={row.eligibilityConditions}
              onChange={(event) => updateRow(row.key, "eligibilityConditions", event.target.value)} />
          </label>
          <div className={styles.partnershipDates}>
            <label>제휴 시작일<input required type="date" max="9999-12-31" value={row.startsOn}
              onChange={(event) => updateRow(row.key, "startsOn", event.target.value)} /></label>
            <label>제휴 종료일<input required type="date" min={row.startsOn || undefined} max="9999-12-31" value={row.endsOn}
              onChange={(event) => updateRow(row.key, "endsOn", event.target.value)} /></label>
          </div>
          {row.startsOn && row.endsOn && row.endsOn < row.startsOn &&
            <p role="alert">제휴 종료일은 시작일보다 빠를 수 없어요.</p>}
          <div><button type="button" aria-label={`제휴 ${index + 1} 삭제`} onClick={() => {
            const rows = state.rows.filter((item) => item.key !== row.key);
            onChange({ ...state, enabled: rows.length > 0, rows, dirty: true });
          }}>제휴 삭제</button></div>
        </fieldset>)}
        <div className={styles.actions}>
          <button type="button" disabled={state.rows.length >= maxPartnerships} onClick={() =>
            onChange({ ...state, rows: [...state.rows, newRow()], dirty: true })}>제휴 추가</button>
          <p>{state.rows.length} / {maxPartnerships}건</p>
        </div>
      </>}
    </>}
  </section>;
}
