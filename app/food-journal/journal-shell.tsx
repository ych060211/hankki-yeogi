import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./journal.module.css";

export function JournalShell({ children, back = "/food-journal" }: { children: ReactNode; back?: string }) {
  return <>
    <header className="site-header">
      <div className="wrap brand"><Link className={styles.brand} href="/">한끼, 여기</Link></div>
    </header>
    <main className={`wrap ${styles.main}`}>
      <Link href={back}>{back === "/explore" ? "음식점 탐색" : "푸드 저널"}</Link>
      {children}
    </main>
  </>;
}
