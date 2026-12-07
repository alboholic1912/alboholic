import ImagePlaceholder from "@/components/ImagePlaceholder/ImagePlaceholder";
import { ArrowIcon } from "@/components/BattleMap/icons";
import { SOURCE_TYPE_LABELS, sourceHref, type SourceLink } from "@/lib/challenge/quiz";
import styles from "./SourceCard.module.css";

/**
 * "Explore the full story": the Story, Person or Battle a question came from. Opens in a new
 * tab, so the quiz or the results stay where they are.
 */
export default function SourceCard({
  source,
  onExplore,
  layout = "row",
}: {
  source: SourceLink;
  onExplore?: () => void;
  /** A row beside an explanation, or a tile in a grid of further reading. */
  layout?: "row" | "tile";
}) {
  return (
    <a
      href={sourceHref(source)}
      target="_blank"
      rel="noopener"
      className={`${styles.card} ${layout === "tile" ? styles.tile : styles.row}`}
      onClick={onExplore}
    >
      <span className={styles.media}>
        <ImagePlaceholder
          tone={source.tone}
          aiImage={source.ai_image && Boolean(source.image)}
          src={source.image ?? undefined}
          alt=""
          sizes={layout === "tile" ? "(min-width: 960px) 360px, (min-width: 640px) 45vw, 90vw" : "96px"}
        />
      </span>
      <span className={styles.text}>
        <span className={styles.type}>{SOURCE_TYPE_LABELS[source.type]}</span>
        <span className={styles.title}>{source.title}</span>
        <span className={styles.cta}>
          Explore the full story
          <ArrowIcon size={14} />
          <span className="visually-hidden"> (opens in a new tab)</span>
        </span>
      </span>
    </a>
  );
}
