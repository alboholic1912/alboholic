import LeaderboardPage from "@/components/Challenge/LeaderboardPage";
import { isBoard } from "@/lib/challenge/quiz";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Leaderboard · Alboholic Challenge",
  description:
    "The best scores on the Alboholic Challenge: today's Daily Challenge, this week and all time.",
  path: "/challenge/leaderboard",
});

/** ?board=daily|weekly|alltime opens that board; anything else opens today's. */
export default async function ChallengeLeaderboardPage({ searchParams }: PageProps<"/challenge/leaderboard">) {
  const { board } = await searchParams;
  return <LeaderboardPage initialBoard={isBoard(board) ? board : "daily"} />;
}
