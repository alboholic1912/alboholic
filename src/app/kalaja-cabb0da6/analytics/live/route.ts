import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { labelsFor } from "@/lib/analytics/labels";
import { includeBotsParam, type Live, type LiveResponse } from "@/lib/analytics/types";

/**
 * Who is on the site right now and the latest page views. The Analytics page asks every few
 * seconds. Bots and unconfirmed views are left out unless ?include_bots=1.
 */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("analytics_live", {
    p_include_bots: includeBotsParam(request.nextUrl.searchParams),
  });

  if (error) {
    const body: LiveResponse = { error: error.message };
    return Response.json(body, { status: error.code === "42501" ? 403 : 500 });
  }

  const live = data as Live;
  const battles = [...live.online, ...live.recent].flatMap((v) => (v.battle ? [v.battle] : []));
  const labels = await labelsFor(
    supabase,
    [...live.online.map((v) => v.path), ...live.recent.map((v) => v.path)],
    battles,
  );

  const body: LiveResponse = { live, labels };
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}
