import type { Metadata } from "next";
import { requireUser } from "@/lib/supabase/dal";
import { listSourcePages } from "@/lib/challenge/studio";
import { CHALLENGE_STUDIO, parseSource } from "@/lib/challenge/studio-common";
import BackLink from "@/components/BackLink/BackLink";
import GenerateForm from "@/components/ChallengeStudio/GenerateForm";
import studio from "../../studio.module.css";
import styles from "@/components/ChallengeStudio/ChallengeStudio.module.css";

export const metadata: Metadata = {
  title: "Generate questions — Studio",
  robots: { index: false, follow: false },
};

export default async function GenerateQuestionsPage({ searchParams }: PageProps<"/kalaja-cabb0da6/challenge/generate">) {
  await requireUser();
  const { source } = await searchParams;
  const pages = await listSourcePages();
  const preset = parseSource(source);
  // Pages with the fewest questions first: they need them most.
  const sorted = [...pages].sort((a, b) => a.live + a.review - (b.live + b.review) || a.title.localeCompare(b.title));

  return (
    <div className={studio.wrap}>
      <div className={studio.backRow}>
        <BackLink href={CHALLENGE_STUDIO} label="Question bank" />
      </div>
      <p className={studio.eyebrow}>Alboholic Challenge</p>
      <div className={studio.toolbar}>
        <h1 className={studio.title}>Generate questions</h1>
      </div>
      <p className={styles.lead}>
        The AI writes questions from one published page, using only what the page says. Each is checked before it is kept:
        every field, its evidence quoted word for word from the page, and no repeat of a question or fact already in the
        bank. Those that pass wait in review; nothing reaches the quiz until you approve it. Each run costs a little and only
        happens when you press the button.
      </p>
      <GenerateForm sources={sorted} defaultSource={preset ? `${preset.type}:${preset.id}` : ""} />
    </div>
  );
}
