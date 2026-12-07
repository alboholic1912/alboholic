import Challenge from "@/components/Challenge/Challenge";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Alboholic Challenge",
  description:
    "How well do you know Albanian history? Ten questions from Illyria to Kosovo, from easy to master, each with the story behind the answer.",
  path: "/challenge",
});

export default function ChallengePage() {
  return <Challenge />;
}
