import LeaderboardPage from "@/components/Challenge/LeaderboardPage";
import { isBoard } from "@/lib/challenge/quiz";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Leaderboard · Alboholic Challenge",
  description:
    "The best scores on the Alboholic Challenge, this week and all time.",
  path: "/challenge/leaderboard",
});

/** ?board=weekly|alltime opens that board; anything else opens this week's. */
export default async function ChallengeLeaderboardPage({ searchParams }: PageProps<"/challenge/leaderboard">) {
  const { board } = await searchParams;
  return <LeaderboardPage initialBoard={isBoard(board) ? board : "weekly"} />;
}
