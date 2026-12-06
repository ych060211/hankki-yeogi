import Link from "next/link";
import { AccountLink } from "./login/account-link";
import { LatestJournalPreview, LatestReviewPreview } from "./landing-stories";
import { categories, categoryIcons } from "./restaurants";
import styles from "./landing.module.css";

const menus = ["찌개 · 백반 · 비빔밥", "짜장 · 짬뽕 · 딤섬", "돈까스 · 라멘 · 덮밥",
  "파스타 · 피자 · 버거", "떡볶이 · 김밥 · 튀김", "커피 · 베이커리 · 차"];
const mission = [
  ["공정한 음식점 탐색", "거리와 메뉴 가격을 중심으로 탐색"],
  ["생활권 중심의 발견", "강의실과 집 근처에서 만나는 동네 음식점"],
  ["골목 소상공인 상생", "제휴 혜택과 사장님이 직접 소개하는 가게 이야기"],
];
const ownerTools = [
  ["음식점 정보 등록", "대표 메뉴, 가격, 위치와 영업 정보를 등록하세요."],
  ["AI 소개문 초안 생성", "가게 정보를 토대로 홍보 소개문의 초안을 준비하세요."],
  ["사장님 직접 검토·발행", "가게 소개를 검토하고 공개할 내용을 결정하세요."],
  ["청년·상생 제휴 연계", "제휴 기관, 혜택, 적용 조건과 기간을 관리하세요."],
];

function ExploreButton({ children = "음식점 탐색하기" }: { children?: string }) {
  return <Link className={styles.primary} href="/explore">{children}<span aria-hidden="true"> →</span></Link>;
}

function JournalButton() {
  return <Link className={styles.secondary} href="/food-journal">푸드 저널 둘러보기</Link>;
}

export default function LandingPage() {
  return <main className={styles.landing}>
    <section className={styles.hero} id="home" aria-labelledby="hero-title">
      <div className={styles.heroTop}>
        <img className={styles.awning} src="/storefront/awning.svg" alt="" fetchPriority="high" />
        <header className={styles.header}>
          <Link className={styles.wordmark} href="/"><span className="brand-icon" aria-hidden="true">🍴</span>
            <span>한끼, 여기<small>우리 동네 맛있는 발견</small></span>
          </Link>
          <nav aria-label="주요 메뉴">
            <Link href="/" aria-current="page">홈</Link><Link href="/explore">음식점 탐색</Link>
            <Link href="/food-journal">푸드 저널</Link><a href="#mission">서비스 소개</a>
          </nav>
          <AccountLink />
        </header>
      </div>
      <div className={styles.window}>
        <div className={styles.reflections} aria-hidden="true"><i /><i /></div>
        <div className={styles.open} aria-hidden="true"><i /><span>● OPEN</span></div>
        <div className={styles.headline}>
          <span className={styles.badge}>우리 동네 골목 맛집 플랫폼</span>
          <h1 id="hero-title">오늘 한 끼, 여기 어때?</h1>
          <p>동네 음식점을 발견하고 우리 가게를 알리는 곳</p>
          <p>우리 동네 작은 가게들과 더 가까워지는 정갈한 미식 탐색.<br className={styles.desktopBreak} />
            골목 속 숨겨진 맛있는 이야기와 따뜻한 한 그릇을 만납니다.</p>
          <div className={styles.actions}><ExploreButton /><JournalButton /></div>
        </div>
        <div className={styles.dining} aria-hidden="true">
          <img src="/storefront/left.webp" alt="" /><img src="/storefront/right.webp" alt="" />
        </div>
      </div>
      <div className={styles.counter}>
        <span>● &nbsp; HANKKI YEOGI DINING STOREFRONT</span><span>정갈한 동네 미식 큐레이션　·　소상공인 상생 플랫폼</span>
      </div>
    </section>

    <section className={styles.section} id="mission">
      <div className={`wrap ${styles.split}`}>
        <div>
          <h2>우리 동네의 작은 맛집들,<br /><em>진짜 이야기를 만나는 방법</em></h2>
          <p>발걸음 닿는 거리와 정직한 한 그릇의 가격으로 숨은 동네 맛집을 발견합니다.</p>
          <p>내 위치 기준 거리와 도보 길찾기, 대표 메뉴와 가격으로 골목의 작은 가게를 찾아보세요.</p>
          <ExploreButton>가까운 음식점 보기</ExploreButton>
        </div>
        <ul className={styles.mission}>{mission.map(([title, description]) => <li key={title}><strong>{title}</strong><p>{description}</p></li>)}</ul>
      </div>
    </section>

    <section className={`${styles.section} ${styles.cardSection}`} id="food-categories">
      <div className="wrap">
        <h2>오늘의 메뉴를 발견해 보세요</h2>
        <p>원하는 카테고리를 선택해 동네 음식점을 찾아보세요.</p>
        <ul className={styles.categories}>{categories.map((category, index) => <li key={category}>
          <Link href={{ pathname: "/explore", query: { category } }}>
            <span aria-hidden="true">{categoryIcons[category]}</span><strong>{category}</strong><small>{menus[index]}</small>
          </Link>
        </li>)}</ul>
      </div>
    </section>

    <section className={`${styles.section} ${styles.discovery}`} id="discovery-preview">
      <div className={`wrap ${styles.split}`}>
        <div><h2>오늘은 어디서 한 끼?</h2><p>음식점과 지역을 검색하고, 지도에서 가까운 가게를 찾아보세요.</p></div>
        <div className={styles.actions}><ExploreButton /></div>
      </div>
    </section>

    <section className={`${styles.section} ${styles.cardSection}`} id="stories">
      <div className="wrap">
        <h2>골목의 맛과 이야기를 만나보세요</h2>
        <div className={styles.storyGrid}>
          <div className={styles.story}><h3>방문 후기</h3><p>음식점 상세에서 실제 방문 후기를 읽고, 방문한 가게에 후기를 남겨보세요.</p>
            <LatestReviewPreview />
            <div className={styles.storyActions}><ExploreButton>방문 후기 탐색하기</ExploreButton></div></div>
          <div className={styles.story}><h3>캠퍼스 &amp; 동네 푸드 저널</h3><p>소비자와 사장님이 방문 경험, 메뉴 이야기와 가게 소식을 함께 나눕니다.</p>
            <LatestJournalPreview />
            <div className={styles.storyActions}><JournalButton /></div></div>
        </div>
      </div>
    </section>

    <section className={`${styles.section} ${styles.owners}`} id="for-owners">
      <div className="wrap"><h2>사장님의 가게를 동네에 알려보세요</h2>
        <ul className={styles.ownerTools}>{ownerTools.map(([title, description]) => <li key={title}><strong>{title}</strong><p>{description}</p></li>)}</ul>
        <Link className={styles.secondary} href="/operator">사장님 서비스 이용하기</Link>
      </div>
    </section>

    <section className={`${styles.section} ${styles.cardSection}`}>
      <div className={`wrap ${styles.receipt}`}><h2>당신의 한 끼가 우리 동네를 잇습니다</h2>
        <p>새로운 동네 맛집을 발견하고, 정성껏 준비한 한 끼의 이야기를 만나보세요.</p>
        <div className={styles.actions}><ExploreButton /><JournalButton /></div>
      </div>
    </section>
    <footer className={styles.footer}><div className="wrap">
      <Link className={styles.wordmark} href="/">한끼, 여기</Link>
      <a href="#mission">서비스 소개</a><Link href="/explore">음식점 찾기</Link><a href="#for-owners">가게 등록 안내</a>
    </div></footer>
  </main>;
}
