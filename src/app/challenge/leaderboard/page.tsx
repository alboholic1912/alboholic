import LeaderboardPage from "@/components/Challenge/LeaderboardPage";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Leaderboard · Alboholic Challenge",
  description:
    "The best scores on the Alboholic Challenge, of all time.",
  path: "/challenge/leaderboard",
});

export default function ChallengeLeaderboardPage() {
  return <LeaderboardPage />;
}
