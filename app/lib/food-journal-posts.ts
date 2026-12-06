import "server-only";

import { database, OperatorError } from "./operator";
import { journalId, readJournalPage, validCategories, type JournalAuthor, type parseJournalPost } from "./food-journal";
import { publishJournalImage } from "./food-journal-media";

type SQL = ReturnType<typeof database>;
type PostInput = ReturnType<typeof parseJournalPost>;

function ownPost(sql: SQL, author: JournalAuthor) {
  return sql`(p.consumer_id = ${author.consumerId} OR p.operator_id = ${author.operatorId})`;
}

function utc(sql: SQL, date: ReturnType<SQL>) {
  return sql`to_char(${date} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
}

function selectPosts(sql: SQL, detail: boolean) {
  const images = detail ? sql`, p.body, COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', i.id, 'url', i.secure_url, 'altText', i.alt_text,
      'position', i.position, 'width', i.width, 'height', i.height) ORDER BY i.position)
    FROM food_journal_images i WHERE i.post_id = p.id
  ), '[]'::jsonb) AS images` : sql`, left(p.body, 160) AS excerpt, (
    SELECT jsonb_build_object('id', i.id, 'url', i.secure_url, 'altText', i.alt_text,
      'width', i.width, 'height', i.height) FROM food_journal_images i WHERE i.post_id = p.id AND i.position = 0
  ) AS cover`;
  return sql`SELECT p.id, p.title, p.category, p.restaurant_id AS "restaurantId", r.name AS "restaurantName",
    CASE WHEN p.consumer_id IS NULL THEN 'operator' ELSE 'consumer' END AS role,
    COALESCE(c.nickname, r.name, '사업자') AS "authorName",
    ${utc(sql, sql`p.created_at`)} AS "createdAt", ${utc(sql, sql`p.published_at`)} AS "publishedAt",
    ${utc(sql, sql`p.updated_at`)} AS "updatedAt" ${images}
    FROM food_journal_posts p LEFT JOIN operator_restaurants r ON r.id = p.restaurant_id
    LEFT JOIN consumer_accounts c ON c.id = p.consumer_id`;
}

export async function listJournalPosts(params: URLSearchParams, author?: JournalAuthor) {
  const { limit, cursor } = readJournalPage(params);
  const category = params.get("category");
  const search = params.get("q")?.trim() ?? "";
  const restaurant = params.get("restaurantId");
  if ((category !== null && !validCategories.includes(category)) || search.length > 100 || search.includes("\u0000")) {
    throw new OperatorError(400, "카테고리 또는 검색어를 확인해 주세요.");
  }
  const restaurantId = restaurant === null ? null : journalId(restaurant);
  const sql = database();
  const date = author ? sql`p.created_at` : sql`p.published_at`;
  const visibility = author ? ownPost(sql, author) : sql`p.published_at <= now() AND p.restaurant_id IS NOT NULL`;
  const items = await sql`
    ${selectPosts(sql, false)}
    WHERE ${visibility}
      AND (${category}::text IS NULL OR p.category = ${category})
      AND (${restaurantId}::uuid IS NULL OR p.restaurant_id = ${restaurantId})
      AND (${search} = '' OR strpos(lower(p.title), lower(${search})) > 0
        OR strpos(lower(p.body), lower(${search})) > 0 OR strpos(lower(r.name), lower(${search})) > 0)
      AND (${cursor?.at ?? null}::timestamptz IS NULL OR
        (${date}, p.id) < (${cursor?.at ?? null}::timestamptz, ${cursor?.id ?? null}::uuid))
    ORDER BY ${date} DESC, p.id DESC LIMIT ${limit + 1}
  `;
  const page = items.slice(0, limit);
  const last = page.at(-1);
  return {
    posts: page,
    nextCursor: items.length > limit
      ? Buffer.from(JSON.stringify([author ? last.createdAt : last.publishedAt, last.id])).toString("base64url")
      : null,
  };
}

export async function readJournalPost(id: string, author?: JournalAuthor) {
  const sql = database();
  const visibility = author ? ownPost(sql, author) : sql`p.published_at <= now() AND p.restaurant_id IS NOT NULL`;
  const [post] = await sql`${selectPosts(sql, true)} WHERE p.id = ${id} AND ${visibility}`;
  if (!post) throw new OperatorError(404, "게시글을 찾을 수 없어요.");
  return post;
}

export async function deleteJournalPost(id: string, author: JournalAuthor) {
  const sql = database();
  const [deleted] = await sql`DELETE FROM food_journal_posts p WHERE p.id = ${id} AND ${ownPost(sql, author)} RETURNING id`;
  if (!deleted) throw new OperatorError(404, "게시글을 찾을 수 없어요.");
}

type Reservation = { id: string; asset_id: string; lease_until: string };

async function reserveUploads(ids: string[], author: JournalAuthor) {
  if (!ids.length) return [] as Reservation[];
  const [result] = await database()`
    WITH eligible AS MATERIALIZED (
      SELECT u.id FROM food_journal_uploads u
      WHERE u.id = ANY(${ids}::uuid[]) AND (u.consumer_id = ${author.consumerId} OR u.operator_id = ${author.operatorId})
        AND u.status = 'uploaded' AND u.validation_status = 'verified' AND u.expires_at > clock_timestamp()
      ORDER BY u.id FOR UPDATE
    ), held AS (
      UPDATE food_journal_uploads u SET status = 'publishing', expires_at = statement_timestamp() + interval '3 minutes'
      FROM eligible e WHERE u.id = e.id AND (SELECT count(*) FROM eligible) = ${ids.length}
      RETURNING u.id, u.cloudinary_asset_id AS asset_id, u.expires_at::text AS lease_until
    )
    SELECT COALESCE(jsonb_agg(held), '[]'::jsonb) AS reservations FROM held
  `;
  const reservations = result.reservations as Reservation[];
  if (reservations.length !== ids.length) throw new OperatorError(409, "사용할 수 없는 임시 이미지가 있어요.");
  return reservations;
}

async function scheduleRecovery(reservations: Reservation[]) {
  if (!reservations.length) return;
  await database()`
    UPDATE food_journal_uploads u SET expires_at = LEAST(u.expires_at, clock_timestamp() + interval '30 seconds')
    FROM jsonb_to_recordset(${JSON.stringify(reservations)}::jsonb) AS r(id uuid, lease_until timestamptz)
    WHERE u.id = r.id AND u.status = 'publishing' AND u.expires_at = r.lease_until
  `;
}

export async function saveJournalPost(id: string, input: PostInput, author: JournalAuthor, editing: boolean) {
  const sql = database();
  const owned = ownPost(sql, author);
  const [existing] = await sql`
    SELECT p.id, ${ownPost(sql, author)} IS TRUE AS mine, ${utc(sql, sql`p.updated_at`)} AS "updatedAt",
      ARRAY(SELECT i.id FROM food_journal_images i WHERE i.post_id = p.id) AS images
    FROM food_journal_posts p WHERE p.id = ${id}
  `;
  if (!editing && existing?.mine) return { id, updatedAt: existing.updatedAt, replayed: true };
  if (editing && !existing?.mine) throw new OperatorError(404, "게시글을 찾을 수 없어요.");
  if (!editing && existing) throw new OperatorError(409, "새 요청 ID를 사용해 주세요.");
  if (editing && (existing.updatedAt !== input.updatedAt ||
    input.images.some(({ imageId }) => imageId && !existing.images.includes(imageId)))) {
    throw new OperatorError(409, "게시글 또는 이미지가 변경되었어요. 다시 불러와 주세요.");
  }

  const [restaurant] = await sql`
    SELECT id FROM operator_restaurants WHERE id = ${input.restaurantId}
      AND (${author.operatorId}::uuid IS NULL OR operator_id = ${author.operatorId})
  `;
  if (!restaurant) throw new OperatorError(404, "연결할 수 있는 음식점을 찾지 못했어요.");

  const reservations = await reserveUploads(input.images.flatMap(({ uploadId }) => uploadId ? [uploadId] : []), author);
  try {
    const published = new Map<string, Awaited<ReturnType<typeof publishJournalImage>> & { lease_until: string }>();
    for (const reservation of reservations) {
      const image = await publishJournalImage(reservation.id, reservation.asset_id);
      published.set(reservation.id, { ...image, lease_until: reservation.lease_until });
    }
    const snapshot = input.images.map(({ uploadId, imageId, altText }, position) => ({
      upload_id: uploadId, image_id: imageId, position, alt_text: altText, ...published.get(uploadId),
    }));
    const gate = sql`EXISTS (SELECT 1 FROM restaurant)
      AND (SELECT count(*) FROM held) = ${reservations.length}
      AND NOT EXISTS (SELECT 1 FROM submitted s WHERE s.image_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM food_journal_images i WHERE i.post_id = ${id} AND i.id = s.image_id
      ))`;
    const save = editing ? sql`
      UPDATE food_journal_posts p SET title = ${input.title}, body = ${input.body}, category = ${input.category},
        restaurant_id = ${input.restaurantId}, updated_at = greatest(clock_timestamp(), p.updated_at + interval '1 microsecond')
      WHERE p.id = ${id} AND ${owned} AND p.updated_at = ${input.updatedAt}::timestamptz AND ${gate}
      RETURNING id, updated_at
    ` : sql`
      INSERT INTO food_journal_posts (id, consumer_id, operator_id, restaurant_id, title, body, category, published_at)
      SELECT ${id}::uuid, ${author.consumerId}::uuid, ${author.operatorId}::uuid, ${input.restaurantId}::uuid,
        ${input.title}, ${input.body}, ${input.category}, now() WHERE ${gate}
      ON CONFLICT (id) DO NOTHING RETURNING id, updated_at
    `;
    const lockRestaurant = sql`
      SELECT id FROM operator_restaurants WHERE id = ${input.restaurantId}
        AND (${author.operatorId}::uuid IS NULL OR operator_id = ${author.operatorId}) FOR KEY SHARE
    `;
    const write = sql`
      WITH submitted AS (
        SELECT * FROM jsonb_to_recordset(${JSON.stringify(snapshot)}::jsonb) AS s(
          upload_id uuid, image_id uuid, position smallint, alt_text text, asset_id text, public_id text,
          secure_url text, format text, byte_size integer, width integer, height integer, lease_until timestamptz
        )
      ), restaurant AS MATERIALIZED (
        ${lockRestaurant}
      ), held AS MATERIALIZED (
        SELECT u.id FROM food_journal_uploads u JOIN submitted s ON s.upload_id = u.id
        WHERE u.status = 'publishing' AND u.expires_at = s.lease_until AND u.expires_at > clock_timestamp()
          AND u.cloudinary_asset_id = s.asset_id AND (u.consumer_id = ${author.consumerId} OR u.operator_id = ${author.operatorId})
        ORDER BY u.id FOR UPDATE OF u
      ), saved AS (
        ${save}
      ), removed AS (
        DELETE FROM food_journal_images i USING saved p WHERE i.post_id = p.id
          AND NOT EXISTS (SELECT 1 FROM submitted s WHERE s.image_id = i.id)
      ), kept AS (
        UPDATE food_journal_images i SET position = s.position, alt_text = s.alt_text
        FROM saved p CROSS JOIN submitted s WHERE i.post_id = p.id AND i.id = s.image_id
      ), consumed AS (
        UPDATE food_journal_uploads u SET status = 'consumed', delivery_type = 'upload',
          cloudinary_public_id = s.public_id, post_id = p.id, consumed_at = clock_timestamp()
        FROM saved p CROSS JOIN submitted s JOIN held h ON h.id = s.upload_id
        WHERE u.id = h.id RETURNING u.id
      ), added AS (
        INSERT INTO food_journal_images
          (post_id, upload_id, cloudinary_asset_id, cloudinary_public_id, secure_url, format, byte_size, width, height, alt_text, position)
        SELECT p.id, s.upload_id, s.asset_id, s.public_id, s.secure_url, s.format, s.byte_size, s.width, s.height, s.alt_text, s.position
        FROM saved p CROSS JOIN submitted s JOIN consumed c ON c.id = s.upload_id
      )
      SELECT id, ${utc(sql, sql`updated_at`)} AS "updatedAt" FROM saved
    `;
    // Defer slot uniqueness so swapping image positions and removing/replacing
    // slots can complete as a single statement without transient conflicts.
    const [,,, rows] = await sql.transaction([
      lockRestaurant,
      sql`SELECT p.id FROM food_journal_posts p WHERE p.id = ${id} AND ${owned} FOR UPDATE`,
      sql`SET CONSTRAINTS food_journal_images_post_id_position_key DEFERRED`,
      write,
    ]);
    if (!rows[0]) throw new OperatorError(409, "게시글 또는 이미지가 변경되었어요. 다시 불러와 주세요.");
    return { id, updatedAt: rows[0].updatedAt, replayed: false };
  } catch (error) {
    // An HTTP failure may occur after commit. Only accelerate recovery for
    // unconsumed uploads still carrying this attempt's exact lease.
    await scheduleRecovery(reservations).catch(() => undefined);
    if (!editing) {
      const check = database();
      const [created] = await check`
        SELECT p.id, ${utc(check, check`p.updated_at`)} AS "updatedAt"
        FROM food_journal_posts p WHERE p.id = ${id} AND ${ownPost(check, author)}
      `.catch(() => []);
      if (created) return { id, updatedAt: created.updatedAt, replayed: true };
    }
    throw error;
  }
}
