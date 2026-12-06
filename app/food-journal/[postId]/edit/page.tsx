import { notFound } from "next/navigation";
import { JournalEditor } from "../../journal-editor";
import { JournalDetail } from "../../journal-detail";
import { JournalShell } from "../../journal-shell";
import { journalRole, journalUuid } from "../../model";

export default async function EditJournalPage({ params, searchParams }: {
  params: Promise<{ postId: string }>;
  searchParams: Promise<{ role?: string; view?: string }>;
}) {
  const { postId } = await params;
  if (!journalUuid(postId)) notFound();
  const { role, view } = await searchParams;
  const preferredRole = journalRole(role);
  return <JournalShell>{view === "1" && preferredRole
    ? <JournalDetail key={postId} postId={postId} ownerRole={preferredRole} />
    : <JournalEditor key={postId} postId={postId} preferredRole={preferredRole} />}
  </JournalShell>;
}
