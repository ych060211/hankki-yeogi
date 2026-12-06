import { neon } from "@neondatabase/serverless";
import { registerHooks } from "node:module";
import { extname } from "node:path";

const [flag = "--dry-run", retryId, ...extra] = process.argv.slice(2);
if (!["--dry-run", "--execute"].includes(flag) || extra.length ||
    (retryId !== undefined && (flag !== "--execute" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(retryId)))) {
  console.error("Usage: npm run journal:cleanup -- [--dry-run | --execute [failed-job-uuid]]");
  process.exit(1);
}

// Node runs the server modules outside of Next.js and needs explicit TS extensions.
registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(context.parentURL?.startsWith(new URL("../app/", import.meta.url).href)
      && /^\.\.?\//.test(specifier) && !extname(specifier)
      ? specifier + ".ts" : specifier, context);
  },
});

try {
  const { serverEnv } = await import("../app/lib/server-env.ts");
  const { inspectJournalCleanup, runJournalCleanup } = await import("../app/lib/food-journal-cleanup.ts");
  const url = serverEnv("DATABASE_URL");
  if (!url) throw new Error();
  const connect = () => neon(url, { fetchOptions: { signal: AbortSignal.timeout(8000) } });
  const targets = await inspectJournalCleanup(connect());
  if (flag === "--dry-run") {
    console.log(JSON.stringify({ mode: "dry-run", targets }));
  } else {
    const { getCloudinary } = await import("../app/lib/cloudinary.ts");
    getCloudinary();
    let requeued = 0;
    if (retryId) {
      const rows = await connect()`
        UPDATE food_journal_storage_jobs SET status = 'pending', attempts = 0, next_attempt_at = now(), updated_at = now()
        WHERE id = ${retryId} AND status = 'failed' RETURNING id
      `;
      requeued = rows.length;
    }
    console.log(JSON.stringify({ mode: "execute", targets, requeued, results: await runJournalCleanup(connect) }));
  }
} catch {
  console.error("푸드 저널 이미지 정리 작업을 완료하지 못했어요.");
  process.exitCode = 1;
}
