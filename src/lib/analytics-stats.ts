/** Shared Analytics computation.
 *
 * Every number the Analytics page shows is produced here, and the Simple
 * Overview page calls the same functions with its own (unfiltered) selection.
 * There is exactly one implementation, so the two pages cannot drift apart:
 * neither of them does any arithmetic of its own.
 *
 * These bodies were lifted verbatim out of analytics-client.tsx when the
 * Simple Overview was added — same order, same fallbacks, same rounding.
 * Change a number here and both pages move together.
 */

export type DateRange = { from: string; to: string };

export type ReelDailyDelta = {
  date: string;
  profile_id: string;
  views: number;
  likes: number;
  comments: number;
  shares: number;
};

export type ProfileSelection = {
  profiles: any[];
  tags: any[];
  filterPlatform: "" | "instagram" | "facebook";
  selectedModels: string[] | null;
  selectedGroups: string[] | null;
  selectedProfiles: string[] | null;
  selectedTags: string[];
};

/** Which profiles the current filter selection covers, plus their display names. */
export function selectProfiles({
  profiles, tags, filterPlatform,
  selectedModels, selectedGroups, selectedProfiles, selectedTags,
}: ProfileSelection) {
  const filteredProfiles = (() => {
  return profiles.filter(p => {
    if (filterPlatform && p.platform !== filterPlatform) return false;
    if (selectedModels !== null && !selectedModels.includes(p.models?.id)) return false;
    if (selectedGroups !== null && !selectedGroups.includes(p.account_groups?.id)) return false;
    if (selectedProfiles !== null && !selectedProfiles.includes(p.id)) return false;
    if (selectedTags.length > 0) {
      const profileTags = p.tags || [];
      const tagNames = tags.filter(t => selectedTags.includes(t.id)).map(t => t.name);
      if (!tagNames.some(tn => profileTags.includes(tn))) return false;
    }
    return true;
  });
  })();

  const filteredProfileIds = new Set(filteredProfiles.map((p: any) => p.id));

  const profileNameMap = (() => {
  const map: Record<string, string> = {};
  profiles.forEach(p => {
    let name = p.instagram_username;
    if (p.status === "suspended") name = `(S) ${name}`;
    else if (!p.is_active) name = `(I) ${name}`;
    map[p.id] = name;
  });
  return map;
  })();

  return { filteredProfiles, filteredProfileIds, profileNameMap };
}

/** Index the raw time series by date and profile. */
export function indexTimeSeries({
  snapshots, conversions, reelDailyDeltas,
}: { snapshots: any[]; conversions: any[]; reelDailyDeltas: ReelDailyDelta[] }) {
  const snapshotsByDateProfile = (() => {
  const map: Record<string, Record<string, any>> = {};
  for (const s of snapshots) {
    const date = s.scraped_at.split("T")[0];
    if (!map[date]) map[date] = {};
    map[date][s.profile_id] = s;
  }
  return map;
  })();

  const conversionsByDateProfile = (() => {
  const map: Record<string, Record<string, { link_clicks: number; new_subs: number }>> = {};
  for (const c of conversions) {
    const date = c.date;
    if (!map[date]) map[date] = {};
    map[date][c.profile_id] = { link_clicks: c.link_clicks || 0, new_subs: c.new_subs || 0 };
  }
  return map;
  })();

  const reelDeltasByDateProfile = (() => {
  const map: Record<string, Record<string, ReelDailyDelta>> = {};
  for (const d of reelDailyDeltas) {
    if (!map[d.date]) map[d.date] = {};
    map[d.date][d.profile_id] = d;
  }
  return map;
  })();

  const availableDates = (() => {
  return Object.keys(snapshotsByDateProfile).sort();
  })();

  return { snapshotsByDateProfile, conversionsByDateProfile, reelDeltasByDateProfile, availableDates };
}

/** The dates with data inside the picked range, plus the one just before it:
 *  without that predecessor the first day in range would book a full total
 *  instead of a delta. */
export function resolveRange(availableDates: string[], dateRange: DateRange) {
  const datesInRange = availableDates.filter(d => d >= dateRange.from && d <= dateRange.to);
  const idx = availableDates.indexOf(datesInRange[0]);
  const dateBeforeRange = idx > 0 ? availableDates[idx - 1] : null;
  return { datesInRange, dateBeforeRange };
}

export type ComputeStatsInput = {
  snapshotsByDateProfile: Record<string, Record<string, any>>;
  conversionsByDateProfile: Record<string, Record<string, { link_clicks: number; new_subs: number }>>;
  reelDeltasByDateProfile: Record<string, Record<string, ReelDailyDelta>>;
  availableDates: string[];
  datesInRange: string[];
  dateBeforeRange: string | null;
  filteredProfileIds: Set<string>;
  profileNameMap: Record<string, string>;
  ofStats: any[];
  profiles: any[];
  models: any[];
  selectedModels: string[] | null;
  selectedGroups: string[] | null;
  selectedProfiles: string[] | null;
  selectedTags: string[];
  filterPlatform: "" | "instagram" | "facebook";
};

export function computeStats({
  snapshotsByDateProfile, conversionsByDateProfile, reelDeltasByDateProfile,
  availableDates, datesInRange, dateBeforeRange, filteredProfileIds, profileNameMap,
  ofStats, profiles, models,
  selectedModels, selectedGroups, selectedProfiles, selectedTags, filterPlatform,
}: ComputeStatsInput) {
  // For each profile, sum up daily deltas across all days in range
  const perProfile: Record<string, {
    name: string; followers: number; views: number;
    likes: number; comments: number; interactions: number;
    linkClicks: number; newSubs: number; estimatedTotalSubs: number;
  }> = {};

  let totalFollowers = 0, totalViews = 0, totalLikes = 0, totalComments = 0;
  let deltaFollowers = 0, deltaViews = 0, deltaLikes = 0, deltaComments = 0;
  let totalLinkClicks = 0, totalNewSubs = 0;
  let profileCount = 0;

  // Get the latest snapshot in range for absolute totals
  const lastDateInRange = datesInRange[datesInRange.length - 1];
  const lastDaySnaps = lastDateInRange ? (snapshotsByDateProfile[lastDateInRange] || {}) : {};

  // Absolute totals from last day in range
  for (const profileId of Array.from(filteredProfileIds)) {
    const snap = lastDaySnaps[profileId];
    if (!snap) continue;
    totalFollowers += snap.followers || 0;
    totalViews += snap.total_reel_views || 0;
    totalLikes += snap.total_reel_likes || 0;
    totalComments += snap.total_reel_comments || 0;
    profileCount++;
  }

  // Build ofStats lookup: date -> model_id -> total_new_subs
  const ofStatsByDateModel: Record<string, Record<string, number>> = {};
  for (const s of ofStats) {
    if (!ofStatsByDateModel[s.date]) ofStatsByDateModel[s.date] = {};
    ofStatsByDateModel[s.date][s.model_id] = s.total_new_subs || 0;
  }

  // Build profile -> model_id lookup
  const profileModelMap: Record<string, string> = {};
  for (const p of profiles) {
    if (p.model_id) profileModelMap[p.id] = p.model_id;
  }

  // Calculate deltas: sum daily changes across the range
  const allDatesForDelta = [...datesInRange];
  for (let i = 0; i < allDatesForDelta.length; i++) {
    const date = allDatesForDelta[i];
    const prevDate = i === 0 ? dateBeforeRange : allDatesForDelta[i - 1];
    const todaySnaps = snapshotsByDateProfile[date] || {};
    const prevSnaps = prevDate ? (snapshotsByDateProfile[prevDate] || {}) : {};

    const convSnaps = conversionsByDateProfile[date] || {};

    const reelDeltas = reelDeltasByDateProfile[date] || {};

    for (const profileId of Array.from(filteredProfileIds)) {
      const today = todaySnaps[profileId];
      if (!today) continue;
      let prev = prevSnaps[profileId];

      // If no prev on standard previous date, look further back for this profile
      if (!prev) {
        const dateIdx = availableDates.indexOf(date);
        for (let j = dateIdx - 1; j >= 0; j--) {
          const candidate = snapshotsByDateProfile[availableDates[j]]?.[profileId];
          if (candidate) { prev = candidate; break; }
        }
      }

      const name = profileNameMap[profileId] || "unknown";

      // First-ever snapshot for this profile: count the full follower base as
      // that day's growth (mirrors the reel logic). From day 2 it's the real
      // daily delta. This way a profile that goes viral on day 1 still has its
      // follower gain tracked instead of being lost.
      const dF = prev ? Math.max(0, (today.followers || 0) - (prev.followers || 0)) : (today.followers || 0);
      // Priority: 1) reel-level deltas from reel_snapshots (most accurate)
      //           2) daily_views from profile_snapshot (fallback for profiles without reel_snapshots)
      //           3) fall back to profile snapshot total diff (legacy)
      const rd = reelDeltas[profileId];
      const dV = rd ? rd.views
               : (today.daily_views != null && today.daily_views > 0) ? today.daily_views
               : (prev ? Math.max(0, (today.total_reel_views || 0) - (prev.total_reel_views || 0)) : 0);
      const dL = rd ? rd.likes
               : (today.daily_likes != null && today.daily_likes > 0) ? today.daily_likes
               : (prev ? Math.max(0, (today.total_reel_likes || 0) - (prev.total_reel_likes || 0)) : 0);
      const dC = rd ? rd.comments
               : (today.daily_comments != null && today.daily_comments > 0) ? today.daily_comments
               : (prev ? Math.max(0, (today.total_reel_comments || 0) - (prev.total_reel_comments || 0)) : 0);

      const conv = convSnaps[profileId];
      const lc = conv?.link_clicks || 0;
      const ns = conv?.new_subs || 0;

      deltaFollowers += dF;
      deltaViews += dV;
      deltaLikes += dL;
      deltaComments += dC;
      totalLinkClicks += lc;
      totalNewSubs += ns;

      if (!perProfile[profileId]) {
        perProfile[profileId] = { name, followers: 0, views: 0, likes: 0, comments: 0, interactions: 0, linkClicks: 0, newSubs: 0, estimatedTotalSubs: 0 };
      }
      perProfile[profileId].followers += dF;
      perProfile[profileId].views += dV;
      perProfile[profileId].likes += dL;
      perProfile[profileId].comments += dC;
      perProfile[profileId].interactions += dL + dC;
      perProfile[profileId].linkClicks += lc;
      perProfile[profileId].newSubs += ns;
    }

    // Proportionally distribute OF total subs to profiles per model for this day
    // Use ALL profiles (not just filtered) as denominator for correct proportions
    const modelTrackedAll: Record<string, number> = {};
    for (const p of profiles) {
      if (!p.model_id) continue;
      const conv = convSnaps[p.id];
      const ns = conv?.new_subs || 0;
      modelTrackedAll[p.model_id] = (modelTrackedAll[p.model_id] || 0) + ns;
    }

    // Distribute OF total subs proportionally to filtered profiles
    const dayOfStats = ofStatsByDateModel[date] || {};
    for (const profileId of Array.from(filteredProfileIds)) {
      const modelId = profileModelMap[profileId];
      if (!modelId) continue;
      const ofTotal = dayOfStats[modelId];
      const modelTotal = modelTrackedAll[modelId];
      if (!ofTotal || !modelTotal) continue;
      const conv = convSnaps[profileId];
      const ns = conv?.new_subs || 0;
      if (ns > 0 && perProfile[profileId]) {
        perProfile[profileId].estimatedTotalSubs += Math.round((ns / modelTotal) * ofTotal);
      }
    }
  }

  const totalInteractions = deltaLikes + deltaComments;
  const totalPosts = Array.from(filteredProfileIds).reduce((sum, pid) => {
    const snap = lastDaySnaps[pid];
    return sum + (snap?.media_count || 0);
  }, 0);
  const avgViews = profileCount > 0 && totalPosts > 0 ? Math.round(totalViews / totalPosts) : 0;
  const viralityRatio = deltaViews > 0 ? ((totalInteractions / deltaViews) * 100).toFixed(2) : "0.00";

  // Sum of proportionally distributed total subs across filtered profiles
  const totalEstimatedSubs = Object.values(perProfile).reduce((sum, p) => sum + p.estimatedTotalSubs, 0);

  // When the user has a "full model" selection (no group/profile/tag/platform
  // narrowing), use the exact OF total sum directly from of_daily_stats instead
  // of the lossy proportional sum. This avoids Math.round drift + missing-snapshot
  // drift. A platform filter narrows the profiles, so the exact full-model total no
  // longer applies — fall back to the proportional projection in that case.
  const isFullModelSelection = selectedGroups === null
    && selectedProfiles === null
    && selectedTags.length === 0
    && filterPlatform === "";
  let exactTotalNewSubs: number | null = null;
  // The same exact figures, kept per model, so a per-model roll-up can show
  // what Analytics shows when you filter down to that single model.
  let exactNewSubsByModel: Record<string, number> | null = null;
  if (isFullModelSelection) {
    // Only count models that have at least one profile in our tool.
    // Prevents subs from models we track in of_daily_stats but haven't
    // onboarded any profiles for (e.g. stephaniesteward without profiles).
    const modelsInUse = new Set(models.map((m: any) => m.id));
    const targetModelIds: Set<string> = selectedModels === null
      ? modelsInUse
      : new Set(selectedModels.filter((id: string) => modelsInUse.has(id)));

    // Additional filter PER DAY: only count a model's subs on a given day if
    // at least one of its profiles actually has views that day. This prevents
    // subs from being counted when a model's profiles exist in the tool but
    // weren't scraped yet (e.g. a profile was just added today, scrape runs
    // tomorrow, but OF subs already arrive tonight).
    // Build: date -> set of model_ids with at least 1 view that day
    const modelsWithViewsPerDay: Record<string, Set<string>> = {};
    for (const date of datesInRange) {
      modelsWithViewsPerDay[date] = new Set();
      const snapsByProfile = snapshotsByDateProfile[date] || {};
      for (const [pid, snap] of Object.entries(snapsByProfile)) {
        const modelId = profileModelMap[pid];
        if (!modelId) continue;
        const reelDelta = reelDeltasByDateProfile[date]?.[pid];
        const viewsDelta = reelDelta?.views ?? ((snap as any).daily_views || 0);
        if (viewsDelta > 0) {
          modelsWithViewsPerDay[date].add(modelId);
        }
      }
    }

    let sum = 0;
    const byModel: Record<string, number> = {};
    for (const s of ofStats) {
      if (!datesInRange.includes(s.date)) continue;
      if (!targetModelIds.has(s.model_id)) continue;
      if (!modelsWithViewsPerDay[s.date]?.has(s.model_id)) continue;
      sum += s.total_new_subs || 0;
      byModel[s.model_id] = (byModel[s.model_id] || 0) + (s.total_new_subs || 0);
    }
    exactTotalNewSubs = sum;
    exactNewSubsByModel = byModel;
  }

  // The value we show as "Total New Subs" — exact when available, else the proportional estimate
  const totalNewSubsDisplay = exactTotalNewSubs !== null ? exactTotalNewSubs : totalEstimatedSubs;

  return {
    totalFollowers, totalViews, totalLikes, totalComments,
    deltaFollowers, deltaViews, deltaLikes, deltaComments,
    totalLinkClicks, totalNewSubs,
    totalInteractions, avgViews, viralityRatio,
    perProfile, profileCount, totalEstimatedSubs,
    totalNewSubsDisplay, isFullModelSelection, exactNewSubsByModel,
  };
}

export type AnalyticsStats = ReturnType<typeof computeStats>;

/** Per-model roll-up of the per-profile numbers computeStats already produced.
 *  A model only appears when at least one of its profiles actually has views in
 *  the range — in this data that is what "has an active reposter" means. */
export function perModelTotals(stats: AnalyticsStats, profiles: any[], models: any[]) {
  const byModel: Record<string, { id: string; name: string; views: number; totalSubs: number; activeProfiles: number }> = {};
  for (const [pid, pData] of Object.entries(stats.perProfile)) {
    const p = profiles.find((pr: any) => pr.id === pid);
    const modelId = p?.model_id || p?.models?.id;
    if (!modelId) continue;
    if (!byModel[modelId]) {
      const m = models.find((mm: any) => mm.id === modelId);
      byModel[modelId] = {
        id: modelId,
        name: m?.nickname || m?.name || "unknown",
        views: 0, totalSubs: 0, activeProfiles: 0,
      };
    }
    byModel[modelId].views += pData.views;
    byModel[modelId].totalSubs += pData.estimatedTotalSubs;
    if (pData.views > 0) byModel[modelId].activeProfiles += 1;
  }
  // Subs per model: prefer the exact of_daily_stats figure — that is the very
  // number Analytics shows when you filter down to this one model, and it is
  // what the headline total is built from, so the cards now add up to it.
  //
  // The proportional estimate above is only a fallback. It silently collapses
  // to 0 whenever a model has no TRACKED new_subs on that day: the
  // distribution divides by the model's tracked sum, so a zero denominator
  // means nothing gets handed out (Autumn Rose, 05.12.2026: of_daily_stats 33,
  // tracked 0 -> card showed 0 while the headline counted all 33).
  const exact = stats.exactNewSubsByModel;
  if (exact) {
    for (const m of Object.values(byModel)) {
      m.totalSubs = exact[m.id] ?? 0;
    }
  }

  return Object.values(byModel)
    .filter(m => m.activeProfiles > 0)
    .sort((a, b) => b.views - a.views);
}
