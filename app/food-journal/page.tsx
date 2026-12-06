import Link from "next/link";
import { JournalDiscovery } from "./journal-feed";
import { JournalShell } from "./journal-shell";
import { journalUuid } from "./model";
import styles from "./journal.module.css";

export default async function FoodJournalPage({ searchParams }: {
  searchParams: Promise<{ restaurantId?: string | string[] }>;
}) {
  const { restaurantId } = await searchParams;
  const filter = journalUuid(restaurantId) ? restaurantId : undefined;
  return <JournalShell back="/explore">
    <div className={styles.heading}>
      <div><h1>푸드 저널</h1><p className={styles.lead}>동네 가게와 손님이 함께 쓰는 미식 이야기</p></div>
      <Link className={`filter-chip ${styles.primary}`} href="/food-journal/new">저널 작성</Link>
    </div>
    <JournalDiscovery key={filter ?? "all"} restaurantId={filter} />
  </JournalShell>;
}
