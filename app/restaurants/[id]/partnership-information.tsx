"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { seoulDate, type Partnership } from "../../partnerships";
import styles from "./detail.module.css";

export function PartnershipInformation({ date, partnerships }: { date: string; partnerships: Partnership[] | null }) {
  const router = useRouter();
  const [today, setToday] = useState(date);

  useEffect(() => {
    let timer: number;
    let requestedDate = date;
    function refreshAtDateChange() {
      window.clearTimeout(timer);
      const now = new Date();
      const current = seoulDate(now);
      setToday(current);
      if (current !== requestedDate) {
        requestedDate = current;
        router.refresh();
      }
      const nextMidnight = Date.parse(`${current}T00:00:00+09:00`) + 86_400_000;
      timer = window.setTimeout(refreshAtDateChange, Math.max(1, nextMidnight - now.getTime()));
    }
    refreshAtDateChange();
    window.addEventListener("pageshow", refreshAtDateChange);
    document.addEventListener("visibilitychange", refreshAtDateChange);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pageshow", refreshAtDateChange);
      document.removeEventListener("visibilitychange", refreshAtDateChange);
    };
  }, [date, router]);

  return <section className={styles.partnerships} aria-labelledby="partnership-information">
    <h3 id="partnership-information">제휴 정보</h3>
    {today !== date ? <p role="status">제휴 정보를 갱신하는 중이에요.</p>
    : partnerships === null ? <p role="status">제휴 정보를 불러오지 못했어요. 잠시 후 다시 확인해 주세요.</p>
    : partnerships.length === 0 ? <p>현재 이용 가능한 제휴 혜택이 없어요.</p>
    : <>
      <p className={styles.partnershipSource}>음식점 사업자가 직접 등록한 제휴 정보입니다.</p>
      <ul className={styles.partnershipList}>
        {partnerships.map((partnership) => <li key={partnership.id}>
          <h4>{partnership.organizationName}</h4>
          <p className={styles.partnershipBenefit}>{partnership.benefit}</p>
          <dl className={styles.facts}>
            <dt>적용 대상 및 조건</dt><dd>{partnership.eligibilityConditions}</dd>
            <dt>기간</dt><dd><time dateTime={partnership.startsOn}>{partnership.startsOn}</time> ~ <time dateTime={partnership.endsOn}>{partnership.endsOn}</time></dd>
          </dl>
        </li>)}
      </ul>
    </>}
  </section>;
}
