import type { Point } from "./restaurants";

type LatLng = object;
type MarkerImage = object;
type Bounds = { extend(position: LatLng): void };
type MapInstance = {
  setCenter(position: LatLng): void;
  getCenter(): LatLng;
  relayout(): void;
  setLevel(level: number): void;
  setBounds(bounds: Bounds): void;
};
type Marker = { setMap(map: MapInstance | null): void };
type LocationOverlay = Marker & { setPosition(position: LatLng): void };

type Maps = {
  load(callback: () => void): void;
  LatLng: new (lat: number, lng: number) => LatLng;
  Map: new (element: HTMLElement, options: { center: LatLng; level: number }) => MapInstance;
  Marker: new (options: { position: LatLng; title: string; clickable?: boolean; image?: MarkerImage }) => Marker;
  MarkerImage: new (src: string, size: object, options: { offset: object }) => MarkerImage;
  Size: new (width: number, height: number) => object;
  Point: new (x: number, y: number) => object;
  CustomOverlay: new (options: {
    position: LatLng; content: HTMLElement; xAnchor: number; yAnchor: number; zIndex: number;
  }) => LocationOverlay;
  Circle: new (options: {
    center: LatLng; radius: number; strokeWeight: number; strokeColor: string;
    strokeOpacity: number; fillColor: string; fillOpacity: number;
  }) => LocationOverlay & { setRadius(radius: number): void };
  Polyline: new (options: {
    path: LatLng[]; strokeWeight: number; strokeColor: string; strokeOpacity: number;
  }) => { setMap(map: MapInstance | null): void };
  LatLngBounds: new () => Bounds;
  InfoWindow: new (options: { position: LatLng; content: HTMLElement; removable: boolean }) => {
    open(map: MapInstance): void;
    close(): void;
  };
  event: {
    addListener(target: MapInstance | Marker, event: string, callback: () => void): void;
    removeListener(target: MapInstance | Marker, event: string, callback: () => void): void;
  };
};

export type MapConnection = { maps: Maps; map: MapInstance };
const browser = () => window as Window & { kakao?: { maps?: Maps } };
let sdk: Promise<Maps> | undefined;

export function loadKakaoMaps(key: string) {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("카카오맵 SDK는 브라우저에서만 실행할 수 있어요."));
  }

  sdk ??= new Promise<Maps>((resolve, reject) => {
    const script = document.createElement("script");
    const timeout = window.setTimeout(() => fail("카카오맵 SDK 초기화 시간이 초과됐어요."), 12000);

    function fail(message: string) {
      window.clearTimeout(timeout);
      script.remove();
      reject(new Error(message));
    }

    script.async = true;
    script.referrerPolicy = "strict-origin-when-cross-origin";
    script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&autoload=false`;
    script.onerror = () => fail("카카오맵 SDK 요청이 실패했어요.");
    script.onload = () => {
      const maps = browser().kakao?.maps;
      if (!maps?.load) {
        fail("카카오맵 SDK를 초기화할 수 없어요.");
        return;
      }
      try {
        maps.load(() => {
          if (typeof maps.Map !== "function" || typeof maps.LatLng !== "function") {
            fail("카카오맵 SDK를 초기화할 수 없어요.");
            return;
          }
          window.clearTimeout(timeout);
          resolve(maps);
        });
      } catch {
        fail("카카오맵 SDK를 초기화할 수 없어요.");
      }
    };
    document.head.append(script);
  }).catch((error) => {
    sdk = undefined;
    throw error;
  });
  return sdk;
}

export function position(maps: Maps, point: Point) {
  return new maps.LatLng(point.lat, point.lng);
}
