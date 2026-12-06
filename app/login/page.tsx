import Link from "next/link";
import { accountOptions } from "./account-options";
import styles from "./login.module.css";

export default function LoginPage() {
  return <>
    <header className="site-header">
      <div className="wrap brand"><Link className={styles.brand} href="/">한끼, 여기</Link></div>
    </header>
    <main className={`wrap ${styles.main}`}>
      <h1>계정 유형 선택</h1>
      <ul className={styles.options}>
        {accountOptions.map(({ href, title, description }) => <li key={href}>
          <Link className={styles.option} href={href}>
            <strong>{title}</strong>
            <span>{description}</span>
          </Link>
        </li>)}
      </ul>
      <Link className="filter-chip" href="/">로그인 없이 둘러보기</Link>
    </main>
  </>;
}
