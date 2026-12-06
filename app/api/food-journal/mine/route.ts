import { requireJournalAuthor } from "../../../lib/food-journal";
import { listJournalPosts } from "../../../lib/food-journal-posts";
import { operatorFailure, operatorResponse } from "../../../lib/operator";

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    return operatorResponse(await listJournalPosts(params, await requireJournalAuthor(params.get("role"))));
  } catch (error) { return operatorFailure(error); }
}
