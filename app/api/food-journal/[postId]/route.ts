import { journalId, requireJournalAuthor } from "../../../lib/food-journal";
import { deleteJournalPost, readJournalPost } from "../../../lib/food-journal-posts";
import { writeJournalPost } from "../../../lib/food-journal-request";
import { operatorFailure, operatorResponse, requireSameOrigin } from "../../../lib/operator";

type Context = { params: Promise<{ postId: string }> };

export async function GET(_request: Request, { params }: Context) {
  try { return operatorResponse({ post: await readJournalPost(journalId((await params).postId)) }); }
  catch (error) { return operatorFailure(error); }
}

export async function PATCH(request: Request, { params }: Context) {
  try { return await writeJournalPost(request, journalId((await params).postId)); }
  catch (error) { return operatorFailure(error); }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    requireSameOrigin(request);
    const author = await requireJournalAuthor(new URL(request.url).searchParams.get("role"));
    const id = journalId((await params).postId);
    await deleteJournalPost(id, author);
    return operatorResponse({ id });
  } catch (error) { return operatorFailure(error); }
}
