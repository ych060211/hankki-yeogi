import "server-only";

import type { database } from "./operator";
import { cloudinaryNotFound, deleteJournalImage, findReservedJournalImage, recoverJournalImage } from "./food-journal-media";

type SQL = ReturnType<typeof database>;

function recoverable(sql: SQL) {
  return sql`status = 'publishing' AND expires_at <= now() AND created_at > now() - interval '48 hours'`;
}

function expiredUploads(sql: SQL) {
  return sql`consumed_at IS NULL AND expires_at <= now()
    AND (status <> 'publishing' OR created_at <= now() - interval '48 hours')`;
}

function dueDeletion(sql: SQL) {
  return sql`(status = 'pending' AND next_attempt_at <= now()) OR (status = 'running' AND lease_expires_at <= now())`;
}

export async function inspectJournalCleanup(sql: SQL) {
  const [[uploads], [jobs]] = await sql.transaction([
    sql`SELECT count(*) FILTER (WHERE ${expiredUploads(sql)})::int AS "expiredUploads",
      count(*) FILTER (WHERE ${recoverable(sql)})::int AS "recoverablePublications"
      FROM food_journal_uploads WHERE consumed_at IS NULL AND expires_at <= now()`,
    sql`SELECT count(*) FILTER (WHERE ${dueDeletion(sql)})::int AS "dueDeletions",
      count(*) FILTER (WHERE status = 'running' AND lease_expires_at <= now())::int AS "expiredLeases",
      count(*) FILTER (WHERE status = 'failed')::int AS "failedJobs"
      FROM food_journal_storage_jobs WHERE status IN ('pending', 'running', 'failed')`,
  ], { readOnly: true });
  return { ...uploads, ...jobs };
}

async function recoverPublication(sql: SQL) {
  const [upload] = await sql`
    WITH due AS (
      SELECT id FROM food_journal_uploads
      WHERE ${recoverable(sql)}
      ORDER BY expires_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE food_journal_uploads u SET expires_at = now() + interval '3 minutes'
    FROM due WHERE due.id = u.id
    RETURNING u.id, u.cloudinary_asset_id, u.expires_at::text AS lease_until
  `;
  if (!upload) return "idle";
  try {
    await recoverJournalImage(upload.id, upload.cloudinary_asset_id);
    const [restored] = await sql`
      UPDATE food_journal_uploads SET status = 'uploaded', delivery_type = 'authenticated', expires_at = now() + interval '1 hour'
      WHERE id = ${upload.id} AND status = 'publishing' AND expires_at = ${upload.lease_until}::timestamptz
        AND expires_at > clock_timestamp() RETURNING id
    `;
    return restored ? "restored" : "leaseLost";
  } catch (error) {
    if (!cloudinaryNotFound(error)) return "deferred";
    const [queued] = await sql`
      DELETE FROM food_journal_uploads
      WHERE id = ${upload.id} AND status = 'publishing' AND expires_at = ${upload.lease_until}::timestamptz
        AND expires_at > clock_timestamp() RETURNING id
    `;
    return queued ? "queued" : "leaseLost";
  }
}

async function processDeletion(sql: SQL) {
  const [job] = await sql`
    WITH due AS (
      SELECT id FROM food_journal_storage_jobs
      WHERE ${dueDeletion(sql)}
      ORDER BY COALESCE(lease_expires_at, next_attempt_at), id LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE food_journal_storage_jobs j
    SET status = 'running', attempts = attempts + 1, lease_token = gen_random_uuid(),
        lease_expires_at = now() + interval '2 minutes', updated_at = now()
    FROM due WHERE due.id = j.id
    RETURNING j.id, j.lease_token, j.attempts, j.cloudinary_asset_id, j.cloudinary_public_id, j.upload_reservation_id, j.delivery_type
  `;
  if (!job) return "idle";
  let outcome = "done";
  try {
    const assetId = job.cloudinary_asset_id ?? await findReservedJournalImage(
      job.cloudinary_public_id, job.upload_reservation_id, job.delivery_type,
    );
    await deleteJournalImage(assetId);
  } catch (error) {
    // For a reservation whose upload response was lost, give the remote
    // upload another chance to become visible before declaring it absent.
    if (!cloudinaryNotFound(error) || (!job.cloudinary_asset_id && job.attempts < 3)) {
      outcome = job.attempts >= 8 ? "failed" : "pending";
    }
  }
  const delay = Math.min(3_600, 30 * 2 ** Math.min(job.attempts - 1, 7));
  const [completed] = await sql`
    UPDATE food_journal_storage_jobs SET status = ${outcome},
      lease_token = NULL, lease_expires_at = NULL,
      next_attempt_at = now() + make_interval(secs => ${delay}), updated_at = now()
    WHERE id = ${job.id} AND status = 'running' AND lease_token = ${job.lease_token}
      AND lease_expires_at > clock_timestamp() RETURNING id
  `;
  return completed ? outcome : "leaseLost";
}

export async function runJournalCleanup(connect: () => SQL, batchSize = 10) {
  const sql = connect();
  const expired = await sql`
    WITH due AS (
      SELECT id FROM food_journal_uploads
      WHERE ${expiredUploads(sql)}
      ORDER BY expires_at, id LIMIT ${batchSize} FOR UPDATE SKIP LOCKED
    )
    DELETE FROM food_journal_uploads u USING due WHERE due.id = u.id RETURNING u.id
  `;
  const counts = { expired: expired.length, restored: 0, queued: 0, deferred: 0, done: 0, pending: 0, failed: 0, leaseLost: 0 };
  for (let index = 0; index < batchSize; index++) {
    const status = await recoverPublication(connect());
    if (status === "idle") break;
    counts[status]++;
  }
  for (let index = 0; index < batchSize; index++) {
    const status = await processDeletion(connect());
    if (status === "idle") break;
    counts[status]++;
  }
  return counts;
}
