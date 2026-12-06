import { journalId, requireJournalAuthor } from "../../../../lib/food-journal";
import { readJournalPost } from "../../../../lib/food-journal-posts";
import { operatorFailure, operatorResponse } from "../../../../lib/operator";

type Context = { params: Promise<{ postId: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const author = await requireJournalAuthor(new URL(request.url).searchParams.get("role"));
    return operatorResponse({ post: await readJournalPost(journalId((await params).postId), author) });
  } catch (error) { return operatorFailure(error); }
}
