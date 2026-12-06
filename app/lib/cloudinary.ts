import "server-only";

import { v2 as cloudinary } from "cloudinary";
import { serverEnv } from "./server-env";

export function getCloudinary() {
  const cloudName = serverEnv("CLOUDINARY_CLOUD_NAME");
  const apiKey = serverEnv("CLOUDINARY_API_KEY");
  const apiSecret = serverEnv("CLOUDINARY_API_SECRET");

  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error("이미지 저장소 설정이 필요해요.");
  }

  cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
  return cloudinary;
}
