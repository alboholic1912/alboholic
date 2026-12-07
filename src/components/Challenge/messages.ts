import { ChallengeRequestError } from "@/lib/challenge/client";
import { NAME_MAX, NAME_MIN, type ChallengeError } from "@/lib/challenge/quiz";

const MESSAGES: Record<ChallengeError, string> = {
  rate_limited: "You've started a lot of quizzes in the last hour. Take a short break and try again.",
  no_questions: "The Challenge is being prepared. Please check back soon.",
  unavailable: "We couldn't reach Alboholic. Check your connection and try again.",
  not_found: "That quiz can no longer be continued. Start a new one.",
  name_invalid: `Use ${NAME_MIN} to ${NAME_MAX} letters, numbers or spaces (. _ ' - are fine too).`,
  name_reserved: "That name is kept for Alboholic itself. Please choose another.",
  name_taken: "Someone else is already on the leaderboard with that name. Please choose another.",
  expired: "A result can go on the leaderboard for a day after the quiz. This one is too old.",
  removed: "This result was taken off the leaderboard and can't be put back on.",
  bad_request: "Something went wrong. Please try again.",
  not_served: "Something went wrong. Please try again.",
  not_finished: "Something went wrong. Please try again.",
};

/** What to tell the visitor when a request fails. */
export function messageFor(error: unknown): string {
  return MESSAGES[error instanceof ChallengeRequestError ? error.code : "unavailable"];
}

/** The same, when putting a result on the leaderboard. */
export function submitMessageFor(error: unknown): string {
  if (error instanceof ChallengeRequestError && error.code === "rate_limited") {
    return "Your network has put a lot of results on today's board already. Try again tomorrow.";
  }
  return messageFor(error);
}
