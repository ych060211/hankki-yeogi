"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { loadKakaoMaps, position, type MapConnection } from "../kakao-map";
import { useConsumer } from "../consumer/consumer-state";
import { AccountLink } from "../login/account-link";
import { clearCurrentLocation, getCurrentLocation, type CurrentLocation } from "../current-location";
import {
  categories, categoryIcons, isValidPoint, regions, restaurantsChanged, searchText, selectRestaurants, sortRestaurants,
  type Point, type Restaurant, type RestaurantSearch, type RestaurantSort,
} from "../restaurants";

const kakaoKey = process.env.NEXT_PUBLIC_KAKAO_JS_KEY?.trim();
const defaultRegion = regions[0];
const number = new Intl.NumberFormat("ko-KR");
const defaultSearch: RestaurantSearch = { kind: "all", label: "전체", center: defaultRegion };
type RestaurantFeed = { status: "loading" } | { status: "error"; message: string }
  | { status: "ready"; restaurants: Restaurant[] };
const noRestaurants: Restaurant[] = [];
const noFavorites: string[] = [];
type LocationOverlays = {
  marker: InstanceType<MapConnection["maps"]["CustomOverlay"]>;
  accuracy: InstanceType<MapConnection["maps"]["Circle"]>;
};

type Category = (typeof categories)[number] | "전체";
const searchStorageKey = "hankki:explore-search";
type SearchSnapshot = { query: string; area: RestaurantSearch; category: Category; sort: RestaurantSort };

function readSearch(): SearchSnapshot | undefined {
  try {
    const saved: Partial<SearchSnapshot> | null = JSON.parse(sessionStorage.getItem(searchStorageKey) ?? "null");
    if (!saved || typeof saved.query !== "string" || saved.query.length > 100) return;
    const { area, category, sort } = saved;
    if (!area || !isValidPoint(area.center) || typeof area.label !== "string"
      || (area.kind !== "all" && ((area.kind !== "region" && area.kind !== "name") || typeof area.term !== "string"))
      || (category !== "전체" && !categories.some((item) => item === category))
      || (sort !== "distance" && sort !== "price-asc" && sort !== "price-desc")) return;
    const preset = area.kind === "region" ? regions.find(({ name }) => name === area.preset?.name) : undefined;
    return { query: saved.query, area: area.kind === "all" ? defaultSearch
      : area.kind === "region" ? { ...area, preset } : area, category, sort };
  } catch { /* Search remains available when storage is disabled. */ }
}

export default function Discovery({ initialCategory }: { initialCategory?: Category }) {
  const router = useRouter();
  const { consumer, refresh: refreshFavorites } = useConsumer();
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const favoriteIds = consumer.status === "ready" ? consumer.restaurantIds : noFavorites;
  const favorites = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const filterFavorites = favoritesOnly && consumer.status === "ready";
  const activeFavoriteFilter = filterFavorites ? favorites : undefined;
  const mapElement = useRef<HTMLDivElement>(null);
  const request = useRef(0);
  const [connection, setConnection] = useState<MapConnection>();
  const [mapError, setMapError] = useState("");
  const [mapReady, setMapReady] = useState(false);
  const [query, setQuery] = useState("");
  const [area, setArea] = useState<RestaurantSearch>(defaultSearch);
  const [currentLocation, setCurrentLocation] = useState<CurrentLocation>();
  const locationRequest = useRef(0);
  const locating = useRef(false);
  const locationOverlays = useRef<LocationOverlays>(undefined);
  const [locationStatus, setLocationStatus] = useState<"idle" | "loading" | "error">("idle");
  const [locationError, setLocationError] = useState("");
  const [category, setCategory] = useState<Category>(initialCategory ?? "전체");
  const [sort, setSort] = useState<RestaurantSort>("distance");
  const [feed, setFeed] = useState<RestaurantFeed>({ status: "loading" });
  const [reload, setReload] = useState(0);
  const [status, setStatus] = useState("");

  // Keep exploration filters across client-side navigation without storing location.
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    const previousSearch = readSearch();
    if (previousSearch) {
      setQuery(previousSearch.query);
      setArea(previousSearch.area);
      setSort(previousSearch.sort);
      setCategory(initialCategory ?? previousSearch.category);
    }
    setRestored(true);
  }, [initialCategory]);
  useEffect(() => {
    if (!restored) return;
    try { sessionStorage.setItem(searchStorageKey, JSON.stringify({ query, area, category, sort })); } catch { /* Optional. */ }
  }, [query, area, category, sort, restored]);

  useEffect(() => {
    if (consumer.status === "loading" || consumer.status === "guest") setFavoritesOnly(false);
  }, [consumer.status]);

  useEffect(() => {
    if (!kakaoKey) return;
    const element = mapElement.current;
    if (!element) return;
    let active = true;
    let cleanup: (() => void) | undefined;
    const fail = (message: string) => {
      if (!active) return;
      setMapError(`${message} 네트워크 연결과 카카오 개발자 콘솔의 지도 사용 설정 및 SDK 도메인(${window.location.origin})을 확인해 주세요.`);
    };

    loadKakaoMaps(kakaoKey).then((maps) => {
      if (!active) return;

      let map: MapConnection["map"] | undefined;
      let tileTimer: number | undefined;
      const onTiles = () => {
        if (!active) return;
        window.clearTimeout(tileTimer);
        setMapError("");
        setMapReady(true);
      };

      const layout = () => {
        if (!active || !element.clientWidth || !element.clientHeight) return;
        if (map) {
          const center = map.getCenter();
          map.relayout();
          map.setCenter(center);
          return;
        }
        try {
          map = new maps.Map(element, { center: position(maps, defaultRegion), level: 4 });
          tileTimer = window.setTimeout(() => fail("지도 타일을 불러오지 못했어요."), 12000);
          maps.event.addListener(map, "tilesloaded", onTiles);
          setConnection({ maps, map });
        } catch {
          window.clearTimeout(tileTimer);
          fail("지도 화면을 초기화하지 못했어요.");
        }
      };

      const observer = new ResizeObserver(layout);
      observer.observe(element);
      cleanup = () => {
        observer.disconnect();
        window.clearTimeout(tileTimer);
        if (map) maps.event.removeListener(map, "tilesloaded", onTiles);
        element.replaceChildren();
      };
    }).catch((error: Error) => fail(error.message));

    return () => {
      active = false;
      cleanup?.();
    };
  }, []);

  useEffect(() => {
    let controller: AbortController | undefined;
    function refresh() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      void (async () => {
        try {
          const response = await fetch("/api/restaurants", { cache: "no-store", signal });
          const data: { restaurants?: Restaurant[]; error?: string } = await response.json();
          if (signal.aborted) return;
          if (!response.ok || !Array.isArray(data.restaurants)) {
            setFeed({ status: "error", message: data.error ?? "음식점 목록을 불러오지 못했습니다." });
            return;
          }
          const next = data.restaurants;
          setFeed((current) => current.status === "ready" && JSON.stringify(current.restaurants) === JSON.stringify(next)
            ? current : { status: "ready", restaurants: next });
        } catch {
          if (!signal.aborted) {
            setFeed({ status: "error", message: "음식점 목록을 불러오지 못했습니다. 연결을 확인해 주세요." });
          }
        }
      })();
    }

    const channel = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel(restaurantsChanged);
    channel?.addEventListener("message", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    refresh();
    return () => {
      controller?.abort();
      channel?.close();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [reload]);

  const restaurants = feed.status === "ready" ? feed.restaurants : noRestaurants;
  const visible = useMemo(
    () => selectRestaurants(activeFavoriteFilter ? restaurants.filter(({ id }) => activeFavoriteFilter.has(id)) : restaurants,
      area, category, currentLocation),
    [restaurants, area, category, currentLocation, activeFavoriteFilter],
  );
  const results = sortRestaurants(visible, sort);

  useEffect(() => {
    if (!connection) return;
    const { maps, map } = connection;
    if (visible.length === 1) {
      map.setLevel(4);
      map.setCenter(position(maps, visible[0]));
    } else if (visible.length > 1) {
      const bounds = new maps.LatLngBounds();
      visible.forEach((restaurant) => bounds.extend(position(maps, restaurant)));
      map.setBounds(bounds);
    } else {
      map.setLevel(area.kind === "all" ? 4 : 7);
      map.setCenter(position(maps, area.kind === "all" && currentLocation ? currentLocation : area.center));
    }
  }, [area, connection, currentLocation, visible]);

  useEffect(() => {
    if (!connection) return;
    const { maps, map } = connection;
    const favoriteImage = favorites.size
      ? new maps.MarkerImage("/favorite-marker.svg", new maps.Size(32, 36), { offset: new maps.Point(16, 35) })
      : undefined;
    const markers = visible.map((restaurant) => {
      const saved = favorites.has(restaurant.id);
      const marker = new maps.Marker({
        position: position(maps, restaurant), title: saved ? `즐겨찾기 · ${restaurant.name}` : restaurant.name,
        clickable: true, ...(saved && { image: favoriteImage }),
      });
      const select = () => router.push(`/restaurants/${restaurant.id}`);
      marker.setMap(map);
      maps.event.addListener(marker, "click", select);
      return () => {
        maps.event.removeListener(marker, "click", select);
        marker.setMap(null);
      };
    });
    return () => markers.forEach((remove) => remove());
  }, [connection, router, visible, favorites]);

  useEffect(() => () => {
    locationOverlays.current?.marker.setMap(null);
    locationOverlays.current?.accuracy.setMap(null);
    locationOverlays.current = undefined;
  }, [connection]);

  useEffect(() => {
    if (!connection || !currentLocation) {
      locationOverlays.current?.marker.setMap(null);
      locationOverlays.current?.accuracy.setMap(null);
      return;
    }

    const { maps, map } = connection;
    const center = position(maps, currentLocation);
    const radius = currentLocation.accuracyMeters;
    const hasAccuracy = Number.isFinite(radius) && radius > 0;

    if (!locationOverlays.current) {
      const dot = document.createElement("div");
      dot.className = "map-location-dot";
      dot.setAttribute("aria-hidden", "true");
      locationOverlays.current = {
        marker: new maps.CustomOverlay({ position: center, content: dot, xAnchor: 0.5, yAnchor: 0.5, zIndex: 3 }),
        accuracy: new maps.Circle({
          center, radius: hasAccuracy ? radius : 1, strokeWeight: 1, strokeColor: "#2563eb",
          strokeOpacity: 0.45, fillColor: "#2563eb", fillOpacity: 0.14,
        }),
      };
    }
    const { marker, accuracy } = locationOverlays.current;
    marker.setPosition(center);
    marker.setMap(map);
    accuracy.setPosition(center);
    if (hasAccuracy) accuracy.setRadius(radius);
    accuracy.setMap(hasAccuracy ? map : null);
    map.setCenter(center);
  }, [connection, currentLocation]);

  useEffect(() => () => {
    locationRequest.current++;
  }, []);

  function changeArea(next: RestaurantSearch) {
    setArea(next);
    setStatus("");
  }

  function chooseRegion(region: (typeof regions)[number]) {
    request.current++;
    setQuery(region.name);
    changeArea({ kind: "region", label: region.name, center: region, term: searchText(region.name), preset: region });
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const label = query.trim();
    const token = ++request.current;
    if (!label) {
      changeArea(defaultSearch);
      return;
    }
    const term = searchText(label);
    const preset = regions.find((region) => [region.name, region.address].some((value) => searchText(value) === term));
    if (preset) {
      chooseRegion(preset);
      return;
    }

    const nameSearch: RestaurantSearch = { kind: "name", label, term, center: area.center };
    if (restaurants.some((restaurant) => searchText(restaurant.name).includes(term))) {
      changeArea(nameSearch);
      return;
    }

    setStatus("지역을 찾는 중이에요…");
    try {
      const params = new URLSearchParams({ query: label, addressOnly: "1" });
      const response = await fetch(`/api/regions?${params}`);
      const result: { point?: Point | null; error?: string } = await response.json();
      if (token !== request.current) return;
      changeArea(result.point && response.ok ? { kind: "region", label, term, center: result.point } : nameSearch);
      if (!response.ok) setStatus(result.error ?? "지역 검색에 실패했어요.");
    } catch {
      if (token !== request.current) return;
      changeArea(nameSearch);
      setStatus("지역 검색에 실패했어요. 잠시 후 다시 시도해 주세요.");
    }
  }

  async function locate() {
    if (locating.current) return;
    locating.current = true;
    const token = ++locationRequest.current;
    setLocationStatus("loading");
    setLocationError("");
    try {
      const point = await getCurrentLocation();
      if (token !== locationRequest.current) return;
      setCurrentLocation(point);
      setSort("distance");
      setLocationStatus("idle");
    } catch (error) {
      if (token !== locationRequest.current) return;
      setCurrentLocation(undefined);
      setLocationStatus("error");
      setLocationError(error instanceof Error ? error.message : "현재 위치를 확인하지 못했어요. 다시 시도해 주세요.");
    } finally {
      locating.current = false;
    }
  }

  function toggleLocation() {
    if (currentLocation) {
      clearCurrentLocation();
      setCurrentLocation(undefined);
      return;
    }
    void locate();
  }

  const mapMessage = !kakaoKey
    ? "지도 연결에 필요한 NEXT_PUBLIC_KAKAO_JS_KEY가 설정되지 않았어요."
    : mapError;

  return (
    <>
      <header className="site-header">
        <div className="wrap discovery-header">
          <Link className="brand brand-home" href="/"><span className="brand-icon" aria-hidden="true">🍴</span> 한끼, 여기</Link>
          <AccountLink returnTo="/explore" />
        </div>
      </header>
      <main className="wrap">
        <section className="intro" aria-labelledby="title">
          <h1 id="title">오늘은 어디서 한 끼?</h1>
          <p>동네 음식점을 발견하고 우리 가게를 알리는 곳</p>
        </section>
        <form className="search" onSubmit={search}>
          <label className="visually-hidden" htmlFor="region">음식점 또는 지역 검색</label>
          <input id="region" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="음식점 이름 또는 지역 이름" maxLength={100} />
          <button className="primary" type="submit" disabled={feed.status === "loading"}>검색</button>
          <button type="button" aria-pressed={Boolean(currentLocation)} disabled={locationStatus === "loading"} onClick={toggleLocation}><span aria-hidden="true">◎</span> {locationStatus === "loading" ? "위치 확인 중…" : currentLocation ? "현재 위치 해제" : "현재 위치"}</button>
        </form>
        <div className="discovery-actions">
          <div className="quick-links" role="group" aria-label="빠른 지역 선택">
            {regions.map((region) => (
              <button className="filter-chip" key={region.name} type="button"
                aria-pressed={area.kind === "region" && area.preset?.name === region.name} onClick={() => chooseRegion(region)}>
                <span aria-hidden="true">📍</span> {region.name}
              </button>
            ))}
          </div>
          <div className="quick-links">
            <Link className="filter-chip" href="/food-journal">푸드 저널</Link>
          </div>
        </div>
        <p className="feedback" role="status">{status}</p>
        <div className="categories" role="group" aria-label="음식 카테고리">
          {(["전체", ...categories] as const).map((item) => (
            <button className="filter-chip" key={item} type="button" aria-pressed={category === item} onClick={() => setCategory(item)}>
              {item !== "전체" && <span aria-hidden="true">{categoryIcons[item]}</span>} {item}
            </button>
          ))}
        </div>
        {consumer.status === "ready" && <button className="filter-chip favorites-filter" type="button"
          aria-pressed={filterFavorites} onClick={() => setFavoritesOnly((value) => !value)}>즐겨찾기만 보기</button>}
        {consumer.status === "error" && <p className="feedback" role="status">즐겨찾기 정보를 불러오지 못했어요.{" "}
          <button type="button" onClick={() => refreshFavorites()}>다시 시도</button></p>}
        <div className="workspace">
          <section className="results" aria-labelledby="results-heading">
            <div className="results-heading">
              <div><h2 id="results-heading">{area.label} 음식점</h2>{feed.status === "ready" && <p>{results.length}곳 · {currentLocation ? "현재 위치" : area.kind === "region" ? area.label : area.center === defaultRegion ? defaultRegion.name : "선택 지역"} 기준 직선거리</p>}</div>
              <label><span className="visually-hidden">정렬</span>
                <select value={sort} onChange={(event) => setSort(event.target.value as RestaurantSort)}>
                  <option value="distance">거리순</option>
                  <option value="price-asc">가격 낮은순</option>
                  <option value="price-desc">가격 높은순</option>
                </select>
              </label>
            </div>
            {feed.status === "loading" ? <p className="empty" role="status">음식점 목록을 불러오는 중입니다.</p>
            : feed.status === "error" ? <div className="empty"><p role="alert">{feed.message}</p><button type="button" onClick={() => { setFeed({ status: "loading" }); setReload(reload + 1); }}>다시 시도</button></div>
            : results.length ? <ul>
              {results.map((restaurant) => (
                <li key={restaurant.id}>
                  <Link className="restaurant" href={`/restaurants/${restaurant.id}`}>
                    <span className="restaurant-icon" aria-hidden="true">{categoryIcons[restaurant.category]}</span>
                    <span className="restaurant-info">
                      <strong>{restaurant.name}</strong>
                      <span className="detail">{restaurant.category} · {restaurant.address}</span>
                      <span>{restaurant.menu} · {number.format(restaurant.price)}원</span>
                    </span>
                    <span className="distance">{restaurant.distance < 1 ? `${Math.round(restaurant.distance * 1000)} m` : `${restaurant.distance.toFixed(1)} km`}</span>
                  </Link>
                </li>
              ))}
            </ul> : <p className="empty">{filterFavorites && !favoriteIds.length ? "아직 즐겨찾기에 저장한 음식점이 없어요."
              : restaurants.length ? "검색 조건에 맞는 음식점이 없습니다." : "등록된 음식점이 없습니다"}</p>}
          </section>
          <section className="map-panel" aria-label="카카오 지도">
            <div className="map-canvas" ref={mapElement} />
            {(!mapReady || mapMessage) && (
              <div className="map-placeholder">
                <div className="map-notice" role={mapMessage ? "alert" : "status"}>
                  <span aria-hidden="true">◎</span>
                  <strong>{mapMessage ? "지도를 표시할 수 없어요" : "카카오맵을 불러오는 중이에요"}</strong>
                  {mapMessage && <p>{mapMessage}</p>}
                </div>
              </div>
            )}
            {mapReady && !mapMessage && (
              <div className="map-label">{area.label}</div>
            )}
            <div className="map-location-controls">
              <div className="map-location-status" role="status">
                {locationStatus === "loading" ? "현재 위치를 확인하는 중이에요…" : locationError}
              </div>
              {mapReady && !mapMessage && (
                <button className="filter-chip" type="button" disabled={locationStatus === "loading"} onClick={locate}>
                  <span aria-hidden="true">◎</span> {locationStatus === "error" ? "현재 위치 다시 시도" : "현재 위치로 이동"}
                </button>
              )}
            </div>
          </section>
        </div>
      </main>
    </>
  );
}
