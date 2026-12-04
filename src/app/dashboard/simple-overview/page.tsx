export const dynamic = 'force-dynamic';

import { createServiceClient as createClient } from "@/lib/supabase/server";
import { SimpleOverviewClient } from "@/components/simple-overview-client";
import { fetchAnalyticsTimeSeries } from "@/lib/analytics-data";
import { getReferenceData } from "@/lib/reference-data";
import { getCurrentUserPerms } from "@/lib/auth/permissions";
import { getCreatorScope, scopeByModel, scopeModels, scopeTimeSeries } from "@/lib/auth/creator-scope";

// Deliberately the same fetch as the Analytics page: same window, same
// baseline, same scoping. This page is a different view of those numbers,
// never a second source for them.
const INITIAL_WINDOW_DAYS = 4;
const HISTORY_DAYS = 60;

function attachRelations(rows: any[], models: any[], groups: any[], platform: string) {
  const modelById = new Map(models.map((m: any) => [m.id, m]));
  const groupById = new Map(groups.map((g: any) => [g.id, g]));
  return rows.map((p: any) => {
    const m = p.model_id ? modelById.get(p.model_id) : null;
    const g = p.account_group_id ? groupById.get(p.account_group_id) : null;
    return {
      ...p,
      platform,
      models: m ? { id: m.id, name: m.name, nickname: m.nickname } : null,
      account_groups: g ? { id: g.id, name: g.name } : null,
    };
  });
}

export default async function SimpleOverviewPage() {
  const supabase = createClient();

  const initialSince = new Date();
  initialSince.setDate(initialSince.getDate() - INITIAL_WINDOW_DAYS);

  const historyMin = new Date();
  historyMin.setDate(historyMin.getDate() - HISTORY_DAYS);
  const minDate = historyMin.toISOString().split("T")[0];

  const [
    { data: profiles },
    { data: fbProfiles },
    reference,
    rawTimeSeries,
    scope,
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, instagram_username, model_id, account_group_id, status, is_active, tags")
      .order("instagram_username"),
    supabase
      .from("facebook_profiles")
      .select("id, name, facebook_url, model_id, account_group_id, status, is_active, tags")
      .eq("is_active", true)
      .order("name"),
    getReferenceData(),
    fetchAnalyticsTimeSeries(supabase, initialSince, { baselineSince: historyMin }),
    getCurrentUserPerms().then(getCreatorScope),
  ]);

  const timeSeries = scopeTimeSeries(rawTimeSeries, scope);
  const { tags } = reference;
  const models = scopeModels(reference.models, scope);
  const groups = scopeByModel(reference.groups, scope);

  const fbProfilesNorm = attachRelations(
    (fbProfiles || []).map((p: any) => ({ ...p, instagram_username: p.name })),
    models, groups, "facebook"
  );

  const allProfiles = scopeByModel([
    ...attachRelations(profiles || [], models, groups, "instagram"),
    ...fbProfilesNorm,
  ], scope);

  const usedModelIds = new Set(allProfiles.map((p: any) => p.model_id || p.models?.id).filter(Boolean));
  const filteredModels = models.filter((m: any) => usedModelIds.has(m.id));

  return (
    <SimpleOverviewClient
      profiles={allProfiles as any}
      snapshots={timeSeries.snapshots}
      conversions={timeSeries.conversions}
      ofStats={timeSeries.ofStats}
      models={filteredModels}
      tags={tags}
      reelDailyDeltas={timeSeries.reelDailyDeltas}
      minDate={minDate}
    />
  );
}
