import type { Metadata } from "next";
import { requireUser } from "@/lib/supabase/dal";
import { CHALLENGE_STUDIO } from "@/lib/challenge/studio-common";
import BackLink from "@/components/BackLink/BackLink";
import ImportForm from "@/components/ChallengeStudio/ImportForm";
import studio from "../../studio.module.css";
import styles from "@/components/ChallengeStudio/ChallengeStudio.module.css";

export const metadata: Metadata = {
  title: "Import questions — Studio",
  robots: { index: false, follow: false },
};

export default async function ImportQuestionsPage() {
  await requireUser();

  return (
    <div className={studio.wrap}>
      <div className={studio.backRow}>
        <BackLink href={CHALLENGE_STUDIO} label="Question bank" />
      </div>
      <p className={studio.eyebrow}>Alboholic Challenge</p>
      <div className={studio.toolbar}>
        <h1 className={studio.title}>Import questions</h1>
      </div>
      <p className={styles.lead}>
        Paste questions as JSON to add many at once. Every question is checked first, and if any has a problem nothing is
        added. Questions already in the bank are skipped, so the same file can be imported again safely.
      </p>
      <ImportForm />
    </div>
  );
}
