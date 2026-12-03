"use client";

import { useState } from "react";
import styles from "../restaurants/[id]/detail.module.css";

export function ConsumerAuthForm({ pending, onSubmit, onModeChange, prompt }: {
  pending: boolean;
  onSubmit: (fields: FormData, register: boolean) => void;
  onModeChange: () => void;
  prompt?: string;
}) {
  const [register, setRegister] = useState(false);
  return (
    <form className={styles.form} aria-label={register ? "소비자 회원가입" : "소비자 로그인"}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(new FormData(event.currentTarget), register);
      }}>
      {prompt && <p>{prompt}</p>}
      {register && <label>공개 닉네임<input name="nickname" required minLength={2} maxLength={30} /></label>}
      <label>이메일<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      <label>비밀번호<input name="password" type="password" autoComplete={register ? "new-password" : "current-password"} required minLength={12} maxLength={128} /></label>
      <div className={styles.actions}>
        <button className={styles.primary} disabled={pending}>{register ? "계정 만들기" : "소비자 로그인"}</button>
        <button type="button" disabled={pending} onClick={() => { setRegister(!register); onModeChange(); }}>
          {register ? "로그인으로 돌아가기" : "소비자 회원가입"}
        </button>
      </div>
    </form>
  );
}

export function consumerCredentials(fields: FormData, register: boolean) {
  return {
    action: register ? "register" : "login", nickname: fields.get("nickname"),
    email: fields.get("email"), password: fields.get("password"),
  };
}
