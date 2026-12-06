"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { clearJournalAccountDrafts } from "../food-journal/journal-drafts";

const path = "/api/consumer/favorites";
export const sessionChanged = "hankki-consumer-session-changed";
const favoritesChanged = "hankki-consumer-favorites-changed";

function notifyOtherTabs(key: string) {
  try { localStorage.setItem(key, `${Date.now()}:${Math.random()}`); } catch { /* Storage is optional. */ }
}

export async function changeConsumerSession(body: object) {
  const response = await fetch("/api/consumer/session", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? "소비자 계정 요청에 실패했어요.");
  if ("action" in body && body.action === "logout") clearJournalAccountDrafts("consumer", data?.accountId);
  window.dispatchEvent(new CustomEvent(sessionChanged, { detail: typeof data?.nickname === "string" }));
  notifyOtherTabs(sessionChanged);
}

type Consumer =
  | { status: "loading" | "guest" | "error" }
  | { status: "ready"; nickname: string; restaurantIds: string[] };
type SaveResult = "saved" | "guest" | "error" | "ignored";
type ConsumerState = {
  consumer: Consumer;
  pending: ReadonlySet<string>;
  refresh: () => void;
  ensureLoaded: () => void;
  setFavorite: (id: string, favorite: boolean) => Promise<SaveResult>;
};
const Context = createContext<ConsumerState>(null);

export function ConsumerProvider({ children }: { children: ReactNode }) {
  const [consumer, setConsumer] = useState<Consumer>({ status: "loading" });
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const started = useRef(false);
  const read = useRef<AbortController>(null);
  const writes = useRef(new Map<string, AbortController>());
  const reloadAfterWrite = useRef(false);

  const refresh = useCallback(async (reset = false) => {
    if (reset) {
      read.current?.abort();
      read.current = null;
      writes.current.forEach((request) => request.abort());
      writes.current.clear();
      reloadAfterWrite.current = false;
      setPending(new Set());
      setConsumer({ status: "loading" });
    }
    if (writes.current.size) {
      reloadAfterWrite.current = true;
      return;
    }
    if (read.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    read.current = controller;
    try {
      const response = await fetch(path, { cache: "no-store", signal });
      if (signal.aborted) return;
      if (response.status === 401) {
        setConsumer({ status: "guest" });
        return;
      }
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (typeof data?.nickname !== "string" || !Array.isArray(data.restaurantIds)) throw new Error();
      if (!signal.aborted) {
        setConsumer({ status: "ready", nickname: data.nickname, restaurantIds: data.restaurantIds });
      }
    } catch {
      if (!signal.aborted) setConsumer({ status: "error" });
    } finally {
      if (read.current === controller) read.current = null;
    }
  }, []);

  const ensureLoaded = useCallback(() => {
    if (started.current) return;
    started.current = true;
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const onSessionChange = () => { if (started.current) void refresh(true); };
    const onStorage = (event: StorageEvent) => {
      if (event.key === sessionChanged) onSessionChange();
      if (event.key === favoritesChanged && started.current) {
        if (read.current) {
          read.current.abort();
          read.current = null;
        }
        void refresh();
      }
    };
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) onSessionChange(); };
    window.addEventListener(sessionChanged, onSessionChange);
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener(sessionChanged, onSessionChange);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [refresh]);

  async function setFavorite(id: string, favorite: boolean): Promise<SaveResult> {
    if (consumer.status !== "ready" || writes.current.has(id)) return "ignored";
    const controller = new AbortController();
    const { signal } = controller;
    if (read.current) {
      read.current.abort();
      read.current = null;
      reloadAfterWrite.current = true;
    }
    writes.current.set(id, controller);
    setPending(new Set(writes.current.keys()));
    try {
      const response = await fetch(`${path}/${id}`, {
        method: favorite ? "PUT" : "DELETE", cache: "no-store", signal,
      });
      if (signal.aborted) return "ignored";
      if (response.status === 401) {
        window.dispatchEvent(new CustomEvent(sessionChanged, { detail: false }));
        notifyOtherTabs(sessionChanged);
        return "guest";
      }
      if (!response.ok) return "error";
      const data = await response.json();
      if (signal.aborted) return "ignored";
      if (data?.restaurantId !== id || data.favorite !== favorite) return "error";
      setConsumer((current) => {
        if (current.status !== "ready") return current;
        const ids = current.restaurantIds;
        return { ...current, restaurantIds: favorite
          ? (ids.includes(id) ? ids : [id, ...ids])
          : ids.filter((savedId) => savedId !== id) };
      });
      notifyOtherTabs(favoritesChanged);
      return "saved";
    } catch {
      return signal.aborted ? "ignored" : "error";
    } finally {
      if (writes.current.get(id) === controller) {
        writes.current.delete(id);
        setPending(new Set(writes.current.keys()));
        if (!writes.current.size && reloadAfterWrite.current) {
          reloadAfterWrite.current = false;
          void refresh();
        }
      }
    }
  }

  return <Context.Provider value={{ consumer, pending, refresh, ensureLoaded, setFavorite }}>{children}</Context.Provider>;
}

export function useConsumer() {
  const state = useContext(Context);
  useEffect(() => { state.ensureLoaded(); }, [state.ensureLoaded]);
  return state;
}
