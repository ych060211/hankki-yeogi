"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { sessionChanged } from "../consumer/consumer-state";
import { accountOptions } from "./account-options";

type AccountOption = (typeof accountOptions)[number];

async function hasSession({ href, sessionField }: AccountOption, signal: AbortSignal) {
  const response = await fetch(`/api${href}/session`, { cache: "no-store", signal });
  if (!response.ok) return false;
  const session = await response.json();
  return typeof session?.[sessionField] === "string" && session[sessionField].length > 0;
}

export function AccountLink() {
  const [accounts, setAccounts] = useState<AccountOption[]>([]);

  useEffect(() => {
    let request: AbortController | undefined;

    async function refresh() {
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      const sessions = await Promise.all(accountOptions.map((account) => hasSession(account, signal).catch(() => false)));
      if (!signal.aborted) setAccounts(accountOptions.filter((_, index) => sessions[index]));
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

  const active = accounts.length === 1 ? accounts[0] : undefined;
  return <Link className="filter-chip account-link" href={active?.href ?? "/login"}>
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="7" r="3.5" />
      <path d="M5 21v-2a7 7 0 0 1 14 0v2" />
    </svg>
    {active?.destination ?? (accounts.length > 1 ? "계정 선택" : "로그인")}
  </Link>;
}
