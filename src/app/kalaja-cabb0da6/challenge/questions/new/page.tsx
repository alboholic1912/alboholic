import type { Metadata } from "next";
import { requireUser } from "@/lib/supabase/dal";
import { listSourcePages, listTopics } from "@/lib/challenge/studio";
import { CHALLENGE_STUDIO, parseSource } from "@/lib/challenge/studio-common";
import BackLink from "@/components/BackLink/BackLink";
import QuestionForm from "@/components/ChallengeStudio/QuestionForm";
import studio from "../../../studio.module.css";

export const metadata: Metadata = {
  title: "New question — Studio",
  robots: { index: false, follow: false },
};

export default async function NewQuestionPage({ searchParams }: PageProps<"/kalaja-cabb0da6/challenge/questions/new">) {
  await requireUser();
  const { source } = await searchParams;
  const [pages, topics] = await Promise.all([listSourcePages(), listTopics()]);
  const preset = parseSource(source);

  return (
    <div className={studio.wrap}>
      <div className={studio.backRow}>
        <BackLink href={`${CHALLENGE_STUDIO}/questions`} label="Questions" />
      </div>
      <p className={studio.eyebrow}>Alboholic Challenge</p>
      <div className={studio.toolbar}>
        <h1 className={studio.title}>Write a question</h1>
      </div>
      <QuestionForm
        question={null}
        sources={pages}
        topics={topics}
        defaultSource={preset ? `${preset.type}:${preset.id}` : undefined}
      />
    </div>
  );
}
