import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/supabase/dal";
import { getQuestion, listSourcePages, listTopics, questionStats } from "@/lib/challenge/studio";
import { CHALLENGE_STUDIO, SOURCE_LABELS } from "@/lib/challenge/studio-common";
import { deleteQuestion, setQuestionState } from "@/lib/challenge/studio-actions";
import { sourceHref } from "@/lib/challenge/quiz";
import BackLink from "@/components/BackLink/BackLink";
import SubmitButton from "@/components/SubmitButton/SubmitButton";
import ConfirmButton from "@/components/ChallengeStudio/ConfirmButton";
import QuestionForm from "@/components/ChallengeStudio/QuestionForm";
import { StatusTag } from "@/components/ChallengeStudio/Tags";
import studio from "../../../studio.module.css";
import styles from "@/components/ChallengeStudio/ChallengeStudio.module.css";

export const metadata: Metadata = {
  title: "Question — Studio",
  robots: { index: false, follow: false },
};

function StateButton({ id, intent, label, primary }: { id: string; intent: string; label: string; primary?: boolean }) {
  return (
    <form action={setQuestionState}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="intent" value={intent} />
      <SubmitButton className={`${studio.button} ${primary ? `${styles.approve}` : ""}`} pendingText="…">
        {label}
      </SubmitButton>
    </form>
  );
}

/** One question: edit every field, preview it, approve or reject it, and see how it plays. */
export default async function QuestionPage({ params, searchParams }: PageProps<"/kalaja-cabb0da6/challenge/questions/[id]">) {
  await requireUser();
  const { id } = await params;
  const { notice, error } = await searchParams;
  const question = await getQuestion(id);
  if (!question) notFound();
  const [pages, topics, stats] = await Promise.all([listSourcePages(), listTopics(), questionStats([question.id])]);
  const played = stats.get(question.id) ?? { played: 0, correct: 0 };
  const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

  const aside = (
    <>
      <section className={studio.panel} aria-labelledby="state">
        <div className={studio.panelHeader}>
          <h2 id="state" className={studio.sectionTitle}>
            Status
          </h2>
          <StatusTag status={question.status} active={question.is_active} />
        </div>
        <div className={studio.actions}>
          {question.status !== "approved" && <StateButton id={question.id} intent="approve" label="Approve" primary />}
          {question.status !== "rejected" && <StateButton id={question.id} intent="reject" label="Reject" />}
          {question.status === "rejected" && <StateButton id={question.id} intent="review" label="Back to review" />}
          {question.status === "approved" &&
            (question.is_active ? (
              <StateButton id={question.id} intent="deactivate" label="Take out of the quiz" />
            ) : (
              <StateButton id={question.id} intent="activate" label="Put back in the quiz" primary />
            ))}
        </div>
      </section>

      <section className={studio.panel} aria-labelledby="details">
        <h2 id="details" className={studio.sectionTitle} style={{ marginBottom: "var(--space-3)" }}>
          Details
        </h2>
        <dl className={styles.dl}>
          <dt>Played</dt>
          <dd>{played.played.toLocaleString("en")}</dd>
          <dt>Answered right</dt>
          <dd>{played.played ? `${Math.round((100 * played.correct) / played.played)}%` : "—"}</dd>
          <dt>Written</dt>
          <dd>{question.origin === "generated" ? "By the generator" : "By hand"}</dd>
          <dt>Added</dt>
          <dd>{date(question.created_at)}</dd>
          <dt>Last changed</dt>
          <dd>{date(question.updated_at)}</dd>
        </dl>
        {question.source_type && question.source_slug && (
          <p className={studio.help} style={{ marginTop: "var(--space-3)" }}>
            From the {SOURCE_LABELS[question.source_type].toLowerCase()} page{" "}
            <a href={sourceHref({ type: question.source_type, slug: question.source_slug })} target="_blank" rel="noreferrer">
              {question.source_title}
            </a>
            .{" "}
            <Link href={`${CHALLENGE_STUDIO}/questions?source=${question.source_type}:${question.source_id}`}>
              All its questions
            </Link>
          </p>
        )}
      </section>

      <form action={deleteQuestion}>
        <input type="hidden" name="id" value={question.id} />
        <ConfirmButton
          className={`${studio.button} ${studio.buttonDanger}`}
          pendingText="Deleting…"
          message="Delete this question for good? A question that has been played can only be taken out of the quiz."
        >
          Delete question
        </ConfirmButton>
      </form>
    </>
  );

  return (
    <div className={studio.wrap}>
      <div className={studio.backRow}>
        <BackLink href={`${CHALLENGE_STUDIO}/questions`} label="Questions" />
      </div>
      <p className={studio.eyebrow}>Alboholic Challenge</p>
      <div className={studio.toolbar}>
        <h1 className={studio.title}>Edit question</h1>
      </div>
      {typeof notice === "string" && <div className={styles.notice}>{notice}</div>}
      {typeof error === "string" && <div className={`${studio.error} ${styles.errorBox}`}>{error}</div>}
      <QuestionForm key={question.updated_at} question={question} sources={pages} topics={topics} aside={aside} />
    </div>
  );
}
