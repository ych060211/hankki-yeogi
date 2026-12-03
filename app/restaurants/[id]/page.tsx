import Link from "next/link";
import { notFound } from "next/navigation";
import { database } from "../../lib/operator";
import { isValidPoint, type Restaurant } from "../../restaurants";
import { RestaurantMap } from "./restaurant-map";
import { Reviews } from "./reviews";
import styles from "./detail.module.css";

export const dynamic = "force-dynamic";
type Detail = Restaurant & { hours: string; closedDays: string; features: string };

export default async function RestaurantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) notFound();

  let restaurant: Detail | undefined;
  try {
    [restaurant] = await database()`
      SELECT id, name, address, category, menu, price, hours, closed_days AS "closedDays",
             features, promotion, latitude AS lat, longitude AS lng
      FROM operator_restaurants WHERE id = ${id}
    ` as Detail[];
  } catch {
    return <main className={`wrap ${styles.main}`}>
      <Link href="/">음식점 탐색</Link>
      <h1>음식점 상세 정보</h1>
      <p role="alert">데이터베이스에서 음식점 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.</p>
    </main>;
  }
  if (!restaurant) notFound();

  const mapLink = `https://map.kakao.com/link/map/${encodeURIComponent(restaurant.name)},${restaurant.lat},${restaurant.lng}`;
  return (
    <>
      <header className="site-header"><div className="wrap brand"><Link className={styles.brand} href="/">한끼, 여기</Link></div></header>
      <main className={`wrap ${styles.main}`}>
        <Link className={styles.back} href="/">음식점 탐색</Link>
        <div className={styles.hero}>
          <p>{restaurant.category}</p>
          <h1>{restaurant.name}</h1>
          <p>{restaurant.address}</p>
        </div>
        <div className={styles.grid}>
          <section className={styles.card} aria-labelledby="restaurant-info">
            <h2 id="restaurant-info">음식점 정보</h2>
            {restaurant.promotion && <p className={styles.promotion}>{restaurant.promotion}</p>}
            <dl className={styles.facts}>
              <dt>대표 메뉴</dt><dd>{restaurant.menu} · {restaurant.price.toLocaleString("ko-KR")}원</dd>
              <dt>영업시간</dt><dd>{restaurant.hours}</dd>
              <dt>휴무일</dt><dd>{restaurant.closedDays}</dd>
              <dt>주요 특징</dt><dd>{restaurant.features || "등록된 정보가 없습니다."}</dd>
            </dl>
          </section>
          <section className={styles.card} aria-labelledby="restaurant-location">
            <h2 id="restaurant-location">음식점 위치</h2>
            <RestaurantMap key={id} name={restaurant.name} lat={restaurant.lat} lng={restaurant.lng} />
            {isValidPoint(restaurant) && <a className={styles.back} href={mapLink} target="_blank" rel="noreferrer">카카오맵에서 위치 보기</a>}
          </section>
        </div>
        <Reviews key={id} id={id} />
      </main>
    </>
  );
}
