import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import { BG, EAGLE_HALF, RED, SITE_HOST, TEXT, jpegResponse, loadFonts, loadImage } from "@/lib/instagram/picture";
import { DIFFICULTY_POINTS, QUESTION_TIME_LIMIT_MS, QUIZ_LENGTH } from "@/lib/challenge/quiz";
import { SITE_NAME } from "@/lib/site";

/**
 * The Alboholic Challenge's Instagram pictures, for the Share button on /challenge: an invitation
 * to take the quiz, with a question from the bank to try (its answer not given away). "story"
 * and "reel" are 1080 x 1920, "post" 1080 x 1350. As with the Story pictures of pages, Instagram
 * never carries a link, so the picture says where to play and the share sheet copies the address
 * for a Link sticker.
 */

const WIDTH = 1080;
const GOLD = "#c8a45e";
const GOLD_BRIGHT = "#e4c584";
const GOLD_LINE = "rgba(200, 164, 94, 0.38)";

/** A real question from the bank (supabase/challenge_seed.sql), its four answers as in the bank. */
const SAMPLE = {
  text: "Which code of customary law of the northern Albanian highlands bears the name of Lekë Dukagjini?",
  options: ["The Statutes of Shkodër", "The Code of Justinian", "The Ottoman sharia", "The Kanun"],
  difficulty: "Easy",
  points: DIFFICULTY_POINTS.easy,
};

type Layout = {
  height: number;
  /** Clear of Instagram's own bar at the top, its reply box or caption at the bottom, and a reel's buttons on the right. */
  top: number;
  bottom: number;
  left: number;
  right: number;
  title: number;
  question: number;
  option: number;
  /** Answers two by two, to fit the shorter post. */
  grid: boolean;
  gap: number;
};

const LAYOUTS: Record<string, Layout> = {
  story: { height: 1920, top: 190, bottom: 300, left: 72, right: 72, title: 104, question: 36, option: 29, grid: false, gap: 48 },
  reel: { height: 1920, top: 200, bottom: 420, left: 80, right: 140, title: 96, question: 34, option: 25, grid: true, gap: 44 },
  post: { height: 1350, top: 64, bottom: 64, left: 72, right: 72, title: 84, question: 32, option: 25, grid: true, gap: 34 },
};

const LETTERS = ["A", "B", "C", "D"];

function Eagle({ size, fill }: { size: number; fill: string }) {
  return (
    <svg width={size} height={size} viewBox="0 6 200 200" fill={fill}>
      <path d={EAGLE_HALF} />
      <path d={EAGLE_HALF} transform="translate(200 0) scale(-1 1)" />
    </svg>
  );
}

export async function GET(request: NextRequest, { params }: RouteContext<"/challenge/picture/[format]">) {
  const { format } = await params;
  const layout = LAYOUTS[format];
  if (!layout) {
    return new Response("Not found", { status: 404 });
  }

  const { height, top, bottom, left, right, gap } = layout;
  const origin = request.nextUrl.origin;
  const artHeight = Math.round(height * 0.62);
  const [fortress, paint, { fonts, serif, sans }] = await Promise.all([
    loadImage(`${origin}/home/fortress.webp`, WIDTH, artHeight, "centre"),
    loadImage(`${origin}/home/grunge.webp`, 900, 900, "centre"),
    loadFonts(),
  ]);
  // Two answers a row: the card's inside (less its padding and border) and the gap between them.
  const optionWidth = layout.grid ? Math.floor((WIDTH - left - right - 2 * 42 - 16) / 2) : undefined;

  const png = await new ImageResponse(
    (
      <div
        style={{
          position: "relative",
          display: "flex",
          width: "100%",
          height: "100%",
          backgroundColor: BG,
          color: TEXT,
          fontFamily: sans,
        }}
      >
        {/* The fortress and flag from the Challenge page, fading into the page colour. */}
        {fortress && (
          // eslint-disable-next-line @next/next/no-img-element -- drawn by ImageResponse, not a page
          <img
            src={fortress}
            alt=""
            width={WIDTH}
            height={artHeight}
            style={{ position: "absolute", top: 0, left: 0, width: WIDTH, height: artHeight, objectFit: "cover", opacity: 0.5 }}
          />
        )}
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: WIDTH,
            height: artHeight + 2,
            backgroundImage: `linear-gradient(180deg, rgba(5, 3, 3, 0.85) 0%, rgba(5, 3, 3, 0.2) 22%, rgba(5, 3, 3, 0.45) 55%, ${BG} 100%)`,
          }}
        />

        {/* Flag-red paint, dry-brushed up from the corner, as on the site. */}
        {paint && (
          // eslint-disable-next-line @next/next/no-img-element -- drawn by ImageResponse, not a page
          <img
            src={paint}
            alt=""
            width={900}
            height={900}
            style={{ position: "absolute", right: -160, bottom: -200, width: 900, height: 900, opacity: 0.32 }}
          />
        )}
        <div
          style={{
            position: "absolute",
            left: 0,
            bottom: 0,
            width: WIDTH,
            height: height * 0.55,
            backgroundImage: "radial-gradient(900px 700px at 0% 100%, rgba(184, 24, 28, 0.3), rgba(5, 3, 3, 0) 70%)",
          }}
        />

        <div
          style={{
            position: "absolute",
            top,
            bottom,
            left,
            right,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          {/* The brand, on the left: Instagram's story editor puts its tools down the right-hand side. */}
          <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 68,
                height: 68,
                borderRadius: 14,
                backgroundImage: "linear-gradient(135deg, #c81f22 0%, #8c1013 100%)",
              }}
            >
              <Eagle size={52} fill="#0a0606" />
            </div>
            <div style={{ fontFamily: serif, fontWeight: 700, fontSize: 44, letterSpacing: -0.5 }}>{SITE_NAME}</div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap }}>
            {/* The invitation. */}
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                <Eagle size={34} fill={GOLD} />
                <div style={{ display: "flex", fontSize: 26, fontWeight: 600, letterSpacing: 7, color: GOLD }}>
                  ALBOHOLIC CHALLENGE
                </div>
              </div>
              <div style={{ display: "flex", width: 420, height: 2, marginTop: 20, backgroundColor: GOLD_LINE }} />
              <div
                style={{
                  display: "flex",
                  marginTop: 30,
                  fontFamily: serif,
                  fontWeight: 700,
                  fontSize: layout.title,
                  lineHeight: 1.04,
                  letterSpacing: -1.5,
                }}
              >
                How well do you know Albanian history?
              </div>
            </div>

            {/* A question to try, as the quiz shows it. */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                padding: 40,
                border: `2px solid ${GOLD_LINE}`,
                borderRadius: 32,
                backgroundColor: "rgba(16, 11, 10, 0.88)",
                boxShadow: "0 30px 80px rgba(0, 0, 0, 0.55)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ display: "flex", fontSize: 24, fontWeight: 600, letterSpacing: 4, color: "rgba(246, 243, 241, 0.6)" }}>
                  CAN YOU ANSWER THIS?
                </div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    padding: "8px 18px",
                    border: "2px solid rgba(246, 243, 241, 0.14)",
                    borderRadius: 999,
                    fontSize: 22,
                    fontWeight: 600,
                    letterSpacing: 2,
                  }}
                >
                  <div style={{ display: "flex", gap: 5 }}>
                    {[0, 1, 2, 3].map((dot) => (
                      <div
                        key={dot}
                        style={{
                          display: "flex",
                          width: 10,
                          height: 10,
                          borderRadius: 5,
                          backgroundColor: dot === 0 ? RED : "transparent",
                          border: dot === 0 ? "none" : "2px solid rgba(246, 243, 241, 0.4)",
                        }}
                      />
                    ))}
                  </div>
                  {SAMPLE.difficulty.toUpperCase()}
                  <div style={{ display: "flex", color: "rgba(246, 243, 241, 0.55)", fontWeight: 400 }}>{SAMPLE.points} pts</div>
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  marginTop: 26,
                  fontFamily: serif,
                  fontWeight: 700,
                  fontSize: layout.question,
                  lineHeight: 1.22,
                }}
              >
                {SAMPLE.text}
              </div>

              <div
                style={
                  layout.grid
                    ? { display: "flex", flexDirection: "row", flexWrap: "wrap", gap: 16, marginTop: 30 }
                    : { display: "flex", flexDirection: "column", gap: 16, marginTop: 30 }
                }
              >
                {SAMPLE.options.map((option, index) => (
                  <div
                    key={option}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 20,
                      ...(optionWidth ? { width: optionWidth } : {}),
                      padding: layout.grid ? "18px 20px" : "16px 24px",
                      border: "2px solid rgba(246, 243, 241, 0.1)",
                      borderRadius: 20,
                      backgroundColor: "rgba(246, 243, 241, 0.04)",
                      fontSize: layout.option,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                        width: layout.option * 1.4,
                        height: layout.option * 1.4,
                        borderRadius: 999,
                        border: `2px solid ${GOLD_LINE}`,
                        color: GOLD_BRIGHT,
                        fontSize: layout.option * 0.7,
                        fontWeight: 600,
                      }}
                    >
                      {LETTERS[index]}
                    </div>
                    {option}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Where to play. */}
          <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
            <div style={{ display: "flex", gap: 34, fontSize: 28, color: "rgba(246, 243, 241, 0.7)" }}>
              {[
                [String(QUIZ_LENGTH), "questions"],
                [String(QUESTION_TIME_LIMIT_MS / 1000), "seconds each"],
                ["4", "levels"],
                ["No", "sign-up"],
              ].map(([value, label]) => (
                <div key={label} style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
                  <div style={{ display: "flex", fontFamily: serif, fontWeight: 700, fontSize: 40, color: TEXT }}>{value}</div>
                  {label}
                </div>
              ))}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 18,
                  padding: "26px 46px",
                  borderRadius: 999,
                  backgroundImage: "linear-gradient(180deg, #d4262b 0%, #a3151a 100%)",
                  boxShadow: "0 18px 50px rgba(184, 24, 28, 0.45)",
                  fontSize: 32,
                  fontWeight: 600,
                  letterSpacing: 4,
                }}
              >
                TAKE THE QUIZ
                <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke={TEXT} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </div>
              <div style={{ display: "flex", fontSize: 30, fontWeight: 600, color: GOLD_BRIGHT }}>{SITE_HOST}/challenge</div>
            </div>
          </div>
        </div>
      </div>
    ),
    { width: WIDTH, height, fonts }
  ).arrayBuffer();

  return jpegResponse(png);
}
