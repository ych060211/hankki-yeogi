import { listJournalPosts } from "../../lib/food-journal-posts";
import { writeJournalPost } from "../../lib/food-journal-request";
import { operatorFailure, operatorResponse } from "../../lib/operator";

export async function GET(request: Request) {
  try { return operatorResponse(await listJournalPosts(new URL(request.url).searchParams)); }
  catch (error) { return operatorFailure(error); }
}

export async function POST(request: Request) {
  try { return await writeJournalPost(request); }
  catch (error) { return operatorFailure(error); }
}
