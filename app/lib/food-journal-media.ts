import "server-only";

import { getCloudinary } from "./cloudinary";

const timeout = 10_000;
const renameOptions = { resource_type: "image", overwrite: false, timeout } as const;
export const journalImagePath = (id: string) => `hankki-yeogi/food-journal/${id}`;
export const publicImagePath = (id: string) => `${journalImagePath(id)}-public`;

export function cloudinaryNotFound(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const failure = error as { http_code?: number; error?: { http_code?: number } };
  return (failure.http_code ?? failure.error?.http_code) === 404;
}

export async function uploadJournalImage(id: string, bytes: Buffer) {
  const sdk = getCloudinary();
  const uploaded = await sdk.uploader.upload(`data:image/webp;base64,${bytes.toString("base64")}`, {
    public_id: journalImagePath(id), resource_type: "image", type: "authenticated",
    overwrite: false, timeout, context: { journal_reservation: id },
  });
  if (uploaded.public_id !== journalImagePath(id) || uploaded.type !== "authenticated" || !uploaded.asset_id) {
    throw new Error("Unexpected upload response");
  }
  return uploaded.asset_id;
}

export async function publishJournalImage(id: string, assetId: string) {
  const sdk = getCloudinary();
  const published = await sdk.uploader.rename(journalImagePath(id), publicImagePath(id), {
    ...renameOptions, type: "authenticated", to_type: "upload",
  });
  const url = new URL(published.secure_url);
  if (published.asset_id !== assetId || published.public_id !== publicImagePath(id) ||
      published.type !== "upload" || published.format !== "webp" || url.protocol !== "https:" ||
      url.hostname !== "res.cloudinary.com" || url.username || url.password || url.search || url.hash ||
      !url.pathname.endsWith(`/${publicImagePath(id)}.webp`) ||
      !Number.isInteger(published.bytes) || published.bytes < 1 || published.bytes > 3_000_000 ||
      ![published.width, published.height].every((size) => Number.isInteger(size) && size > 0 && size <= 1600)) {
    throw new Error("Unexpected published image");
  }
  return {
    asset_id: assetId, public_id: published.public_id, secure_url: url.href,
    format: published.format, byte_size: published.bytes, width: published.width, height: published.height,
  };
}

export async function recoverJournalImage(id: string, assetId: string) {
  const sdk = getCloudinary();
  const result = await sdk.api.resources_by_asset_ids([assetId], { timeout });
  const [found] = result.resources;
  if (!found) throw { http_code: 404 };
  if (found.asset_id !== assetId || found.resource_type !== "image") throw new Error("Asset identity mismatch");
  if (found.type === "authenticated" && found.public_id === journalImagePath(id)) return;
  if (found.type !== "upload" || found.public_id !== publicImagePath(id)) throw new Error("Unknown asset state");
  const restored = await sdk.uploader.rename(publicImagePath(id), journalImagePath(id), {
    ...renameOptions, type: "upload", to_type: "authenticated", invalidate: true,
  });
  if (restored.asset_id !== assetId || restored.type !== "authenticated" || restored.public_id !== journalImagePath(id)) {
    throw new Error("Unexpected recovered image");
  }
}

export async function previewJournalImage(id: string) {
  const sdk = getCloudinary();
  const url = sdk.utils.private_download_url(journalImagePath(id), "webp", {
    resource_type: "image", type: "authenticated", expires_at: Math.floor(Date.now() / 1000) + 60,
  });
  const upstream = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeout) });
  if (!upstream.ok || !upstream.body) throw new Error("Image preview unavailable");
  return new Response(upstream.body, {
    headers: { "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" },
  });
}

export async function findReservedJournalImage(publicId: string, reservationId: string, type: string) {
  if (publicId !== journalImagePath(reservationId) || type !== "authenticated") throw new Error("Unknown reservation");
  const asset = await getCloudinary().api.resource(publicId, { resource_type: "image", type, context: true, timeout });
  if (
    asset.context?.custom?.journal_reservation !== reservationId ||
    asset.type !== type || asset.public_id !== publicId || typeof asset.asset_id !== "string"
  ) throw new Error("Reservation identity mismatch");
  return asset.asset_id as string;
}

export async function deleteJournalImage(assetId: string) {
  const sdk = getCloudinary();
  const result = await sdk.api.delete_resources_by_asset_ids([assetId], { invalidate: true, timeout });
  const status = (result as unknown as { deleted?: Record<string, string> }).deleted?.[assetId];
  if (status === "deleted" || status === "not_found" || status === "not found") return;
  const { resources } = await sdk.api.resources_by_asset_ids([assetId], { timeout });
  if (!Array.isArray(resources) || resources.some((asset) => asset.asset_id === assetId)) throw new Error("Deletion not confirmed");
}
