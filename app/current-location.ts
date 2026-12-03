import type { Point } from "./restaurants";

export type CurrentLocation = Point & { accuracyMeters: number };

const unavailable = "현재 위치를 확인할 수 없어요. 기기의 위치 서비스를 확인하고 다시 시도해 주세요.";
let recentLocation: { point: CurrentLocation; measuredAt: number } | undefined;

export function clearCurrentLocation() {
  recentLocation = undefined;
}

export async function getCurrentLocation({ reuseRecent = false } = {}): Promise<CurrentLocation> {
  if (!window.isSecureContext) {
    throw new Error("현재 위치를 확인하려면 HTTPS 또는 localhost에서 접속해 주세요.");
  }
  if (!navigator.geolocation) {
    throw new Error("이 브라우저에서는 현재 위치를 사용할 수 없어요.");
  }
  if (reuseRecent && recentLocation && Date.now() - recentLocation.measuredAt < 60_000) {
    return recentLocation.point;
  }
  clearCurrentLocation();

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) => {
        const { latitude: lat, longitude: lng, accuracy } = coords;
        if (!(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180)) {
          reject(new Error(unavailable));
          return;
        }
        const point = { lat, lng, accuracyMeters: accuracy };
        recentLocation = { point, measuredAt: timestamp };
        resolve(point);
      },
      ({ code }) => {
        switch (code) {
          case 1:
            reject(new Error("위치 접근이 차단됐어요. 브라우저에서 이 사이트의 위치 권한을 허용해 주세요."));
            break;
          case 3:
            reject(new Error("현재 위치 확인 시간이 초과됐어요. 다시 시도해 주세요."));
            break;
          default:
            reject(new Error(unavailable));
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  });
}
