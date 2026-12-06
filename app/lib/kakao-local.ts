import "server-only";

type KakaoDocument = { x: string; y: string; address_name?: string; road_address?: { address_name: string } | null };

export async function lookup(kind: "address" | "keyword", query: string, key: string, signal: AbortSignal, request = fetch) {
  const url = new URL(`https://dapi.kakao.com/v2/local/search/${kind}.json`);
  url.search = new URLSearchParams({ query, size: "1" }).toString();
  const response = await request(url, {
    headers: { Authorization: `KakaoAK ${key}` },
    cache: "no-store",
    signal,
  });
  if (!response.ok) throw new Error("Kakao Local request failed");
  const { documents }: { documents: KakaoDocument[] } = await response.json();
  const match = documents[0];
  if (!match) return null;
  const lat = Number(match.y);
  const lng = Number(match.x);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new Error("Invalid coordinates");
  return { lat, lng, address: match.road_address?.address_name ?? match.address_name };
}

