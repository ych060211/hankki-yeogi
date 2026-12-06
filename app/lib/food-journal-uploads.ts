import "server-only";

import { randomUUID } from "node:crypto";
import { boundedBody, maxImageBytes, type JournalAuthor } from "./food-journal";
import { normalizeJournalImage } from "./food-journal-image";
import { journalImagePath, uploadJournalImage } from "./food-journal-media";
import { database, limitAccountAttempts, OperatorError } from "./operator";

export async function createJournalUpload(request: Request, author: JournalAuthor) {
  await limitAccountAttempts(database(), `food-journal-upload:${author.role}:${author.consumerId ?? author.operatorId}`);
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data\s*;/i.test(contentType)) throw new OperatorError(415, "이미지 파일을 전송해 주세요.");
  const bytes = await boundedBody(request, maxImageBytes + 16_384);
  const form = await new Response(bytes, { headers: { "Content-Type": contentType } }).formData().catch(() => null);
  const files = form?.getAll("file") ?? [];
  if (!form || files.length !== 1 || typeof files[0] === "string" || [...form.keys()].length !== 1) {
    throw new OperatorError(400, "이미지 파일을 한 장씩 올려 주세요.");
  }
  const normalized = await normalizeJournalImage(files[0]);
  const id = randomUUID();
  await database()`
    INSERT INTO food_journal_uploads (id, consumer_id, operator_id, cloudinary_public_id, expires_at)
    VALUES (${id}, ${author.consumerId}, ${author.operatorId}, ${journalImagePath(id)}, now() + interval '24 hours')
  `;
  let assetId: string;
  try {
    assetId = await uploadJournalImage(id, normalized);
  } catch (error) {
    // A timed-out upload may still complete at Cloudinary. Keep its
    // reservation available for the worker to reconcile after a grace period.
    await database()`
      UPDATE food_journal_uploads SET expires_at = now() + interval '5 minutes'
      WHERE id = ${id} AND status = 'pending'
    `.catch(() => undefined);
    throw error;
  }
  const [saved] = await database()`
    UPDATE food_journal_uploads SET cloudinary_asset_id = ${assetId}, status = 'uploaded', validation_status = 'verified'
    WHERE id = ${id} AND status = 'pending' AND expires_at > now() RETURNING expires_at AS "expiresAt"
  `;
  if (!saved) {
    await database()`
      INSERT INTO food_journal_storage_jobs (cloudinary_asset_id, cloudinary_public_id, delivery_type, upload_reservation_id)
      VALUES (${assetId}, ${journalImagePath(id)}, 'authenticated', ${id}) ON CONFLICT DO NOTHING
    `;
    throw new OperatorError(409, "업로드 예약이 만료되었어요. 다시 올려 주세요.");
  }
  return { id, expiresAt: saved.expiresAt };
}

export async function requirePreviewableUpload(id: string, author: JournalAuthor) {
  const [upload] = await database()`
    SELECT id, expires_at FROM food_journal_uploads WHERE id = ${id}
      AND (consumer_id = ${author.consumerId} OR operator_id = ${author.operatorId})
      AND status = 'uploaded' AND validation_status = 'verified' AND expires_at > now()
  `;
  if (!upload) throw new OperatorError(404, "임시 이미지를 찾을 수 없어요.");
  return new Date(upload.expires_at).toISOString();
}

export async function cancelJournalUpload(id: string, author: JournalAuthor) {
  const [removed] = await database()`
    DELETE FROM food_journal_uploads WHERE id = ${id}
      AND (consumer_id = ${author.consumerId} OR operator_id = ${author.operatorId})
      AND status = 'uploaded' RETURNING id
  `;
  if (!removed) throw new OperatorError(404, "취소할 수 있는 임시 이미지를 찾을 수 없어요.");
}
