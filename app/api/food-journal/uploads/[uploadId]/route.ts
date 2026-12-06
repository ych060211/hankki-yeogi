import { journalId, requireJournalAuthor } from "../../../../lib/food-journal";
import { previewJournalImage } from "../../../../lib/food-journal-media";
import { cancelJournalUpload, requirePreviewableUpload } from "../../../../lib/food-journal-uploads";
import { operatorFailure, operatorResponse, requireSameOrigin } from "../../../../lib/operator";

type Context = { params: Promise<{ uploadId: string }> };

export async function HEAD(request: Request, { params }: Context) {
  try {
    const author = await requireJournalAuthor(new URL(request.url).searchParams.get("role"));
    const expiresAt = await requirePreviewableUpload(journalId((await params).uploadId), author);
    return new Response(null, { headers: { "Cache-Control": "private, no-store", "X-Upload-Expires-At": expiresAt } });
  } catch (error) {
    const failure = operatorFailure(error);
    return new Response(null, { status: failure.status, headers: failure.headers });
  }
}

export async function GET(request: Request, { params }: Context) {
  try {
    const author = await requireJournalAuthor(new URL(request.url).searchParams.get("role"));
    const id = journalId((await params).uploadId);
    await requirePreviewableUpload(id, author);
    return await previewJournalImage(id);
  } catch (error) { return operatorFailure(error); }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    requireSameOrigin(request);
    const author = await requireJournalAuthor(new URL(request.url).searchParams.get("role"));
    const id = journalId((await params).uploadId);
    await cancelJournalUpload(id, author);
    return operatorResponse({ id });
  } catch (error) { return operatorFailure(error); }
}
