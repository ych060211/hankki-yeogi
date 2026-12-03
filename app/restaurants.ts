export type Point = { lat: number; lng: number };

export function isValidPoint(value: unknown): value is Point {
  if (!value || typeof value !== "object") return false;
  const { lat, lng } = value as Partial<Point>;
  return typeof lat === "number" && lat >= -90 && lat <= 90
    && typeof lng === "number" && lng >= -180 && lng <= 180;
}

export const categories = ["한식", "중식", "일식", "양식", "분식", "카페·디저트"] as const;
type Category = (typeof categories)[number];

export const categoryIcons: Record<Category, string> = {
  한식: "🍚", 중식: "🥟", 일식: "🍣", 양식: "🍝", 분식: "🍢", "카페·디저트": "☕",
};

export const regions = [
  { name: "망원동", address: "서울 마포구 망원동", lat: 37.556, lng: 126.9063 },
  { name: "연남동", address: "서울 마포구 연남동", lat: 37.564, lng: 126.9238 },
  { name: "성수동", address: "서울 성동구 성수동", lat: 37.5446, lng: 127.0559 },
];

export type Restaurant = Point & {
  id: string;
  name: string;
  address: string;
  category: Category;
  menu: string;
  price: number;
  promotion?: string;
};

export const restaurantsChanged = "hankki-restaurants-changed";

export function notifyRestaurantsChanged() {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(restaurantsChanged);
  channel.postMessage(null);
  channel.close();
}

export function distanceKm(from: Point, to: Point) {
  const radians = Math.PI / 180;
  const halfLat = Math.sin((to.lat - from.lat) * radians / 2);
  const halfLng = Math.sin((to.lng - from.lng) * radians / 2);
  const haversine = halfLat ** 2 + Math.cos(from.lat * radians) * Math.cos(to.lat * radians) * halfLng ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, haversine)));
}

export type RestaurantSort = "distance" | "price-asc" | "price-desc";

type Region = (typeof regions)[number];
export type RestaurantSearch = { label: string; center: Point } & (
  | { kind: "all" }
  | { kind: "name"; term: string }
  | { kind: "region"; term: string; preset?: Region }
);

export function searchText(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
}

export function selectRestaurants(
  restaurants: Restaurant[],
  search: RestaurantSearch,
  category: Category | "전체",
  currentLocation?: Point,
) {
  const origin = currentLocation ?? search.center;
  return restaurants.filter((restaurant) => {
    if (category !== "전체" && restaurant.category !== category) return false;
    if (search.kind === "all") return true;
    if (search.kind === "name") return searchText(restaurant.name).includes(search.term);
    if (search.preset) {
      return searchText(restaurant.address).includes(searchText(search.preset.name))
        || distanceKm(search.center, restaurant) <= 1;
    }
    return searchText(restaurant.address).includes(search.term) || distanceKm(search.center, restaurant) <= 3;
  }).map((restaurant) => ({ ...restaurant, distance: distanceKm(origin, restaurant) }));
}

export function sortRestaurants<T extends Restaurant & { distance: number }>(restaurants: T[], sort: RestaurantSort) {
  return [...restaurants].sort((a, b) => {
    const priceOrder = sort === "price-asc" ? a.price - b.price : sort === "price-desc" ? b.price - a.price : 0;
    return priceOrder || a.distance - b.distance || a.name.localeCompare(b.name, "ko") || a.id.localeCompare(b.id);
  });
}
