import { getAllQuestionsAdmin } from "@/services/product_question.service";
import { QATable } from "@/components/admin/qa/qa-table";

export default async function QAPage() {
  let questions: Awaited<ReturnType<typeof getAllQuestionsAdmin>> = [];
  let error: string | null = null;

  try {
    // Products and users for "Create question" are searched on demand in
    // the dialog, so the page no longer loads every product and profile.
    questions = await getAllQuestionsAdmin();
  } catch (e) {
    console.error("Failed to load Q&A data:", e);
    error = "Failed to load Q&A. Make sure you are signed in as an admin.";
  }

  return <QATable questions={questions} error={error} />;
}
