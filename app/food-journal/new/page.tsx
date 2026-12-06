import { JournalEditor } from "../journal-editor";
import { JournalShell } from "../journal-shell";

export default function NewJournalPage() {
  return <JournalShell><JournalEditor /></JournalShell>;
}
