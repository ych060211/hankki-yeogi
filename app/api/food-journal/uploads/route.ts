import { requireJournalAuthor } from "../../../lib/food-journal";
import { createJournalUpload } from "../../../lib/food-journal-uploads";
import { operatorFailure, operatorResponse, requireSameOrigin } from "../../../lib/operator";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const author = await requireJournalAuthor(new URL(request.url).searchParams.get("role"));
    return operatorResponse({ upload: await createJournalUpload(request, author) }, 201);
  } catch (error) { return operatorFailure(error); }
}
