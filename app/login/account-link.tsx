"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { sessionChanged } from "../consumer/consumer-state";
import { accountPreference } from "./return-path";
import { accountOptions } from "./account-options";

type AccountOption = (typeof accountOptions)[number];

async function hasSession({ href, sessionField }: AccountOption, signal: AbortSignal) {
  const response = await fetch(`/api${href}/session`, { cache: "no-store", signal });
  if (!response.ok) return false;
  const session = await response.json();
  return typeof session?.[sessionField] === "string" && session[sessionField].length > 0;
}

export function AccountLink({ returnTo = "/" }: { returnTo?: "/" | "/explore" }) {
  const login = { pathname: "/login", query: { returnTo } };
  const [preferred, setPreferred] = useState<string>();
  const [accounts, setAccounts] = useState<AccountOption[]>([]);

  useEffect(() => {
    let request: AbortController | undefined;

    async function refresh() {
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      const sessions = await Promise.all(accountOptions.map((account) => hasSession(account, signal).catch(() => false)));
      if (!signal.aborted) {
        setAccounts(accountOptions.filter((_, index) => sessions[index]));
        try { setPreferred(sessionStorage.getItem(accountPreference) ?? undefined); } catch { setPreferred(undefined); }
      }
    }

    function onStorage(event: StorageEvent) {
      if (event.key === sessionChanged) void refresh();
    }
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) void refresh();
    }

    void refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener(sessionChanged, refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      request?.abort();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener(sessionChanged, refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const active = accounts.length === 1 ? accounts[0] : accounts.find(({ href }) => href === `/${preferred}`);
  return <div className="header-accounts">
    <Link className="filter-chip account-link" href={active?.href ?? login}>
      {active?.href === "/operator" ? "사장님 마이페이지" : active?.destination ?? (accounts.length > 1 ? "계정 선택" : "로그인")}
    </Link>
    {active?.href === "/operator" && <Link className="filter-chip account-link header-primary" href="/operator#restaurant-editor">음식점 등록</Link>}
    {accounts.length > 1 && active && <Link className="filter-chip account-link" href={login}>계정 전환</Link>}
  </div>;
}
