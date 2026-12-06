import { notFound } from "next/navigation";
import { JournalDetail } from "../journal-detail";
import { JournalShell } from "../journal-shell";
import { journalUuid } from "../model";

export default async function JournalPostPage({ params }: { params: Promise<{ postId: string }> }) {
  const { postId } = await params;
  if (!journalUuid(postId)) notFound();
  return <JournalShell><JournalDetail key={postId} postId={postId} /></JournalShell>;
}
