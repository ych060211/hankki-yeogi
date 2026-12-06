import "server-only";

import sharp from "sharp";
import { maxImageBytes } from "./food-journal";
import { OperatorError } from "./operator";

export async function normalizeJournalImage(file: File) {
  if (!file.size) throw new OperatorError(400, "이미지 파일을 선택해 주세요.");
  if (file.size > maxImageBytes) throw new OperatorError(413, "이미지는 한 장에 최대 3,000,000바이트까지 올릴 수 있어요.");
  const input = Buffer.from(await file.arrayBuffer());
  const format = input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff ? "jpeg"
    : input.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" ? "png"
    : input.toString("ascii", 0, 4) === "RIFF" && input.toString("ascii", 8, 12) === "WEBP" ? "webp" : null;
  if (!format) throw new OperatorError(415, "JPEG, PNG, WebP 이미지만 올릴 수 있어요.");
  try {
    const image = sharp(input, { limitInputPixels: 24_000_000, failOn: "warning" });
    const metadata = await image.metadata();
    if (metadata.format !== format || !metadata.width || !metadata.height || metadata.width * metadata.height > 24_000_000
      || (metadata.pages ?? 1) > 1) throw new Error();
    // Decode the original before resizing so truncated input cannot pass via shrink-on-load.
    const output = await image.autoOrient().resize(1600, 1600, { fit: "inside", withoutEnlargement: true, fastShrinkOnLoad: false })
      .webp({ quality: 80 }).toBuffer();
    if (output.length > maxImageBytes) throw new Error();
    return output;
  } catch {
    throw new OperatorError(422, "이미지를 처리할 수 없어요. 손상되지 않은 2,400만 픽셀 이하의 정지 이미지를 사용해 주세요.");
  }
}
