"use client";

import { useState, useMemo, useEffect } from "react";
import { selectProfiles, indexTimeSeries, resolveRange, computeStats, perModelTotals } from "@/lib/analytics-stats";
import { localToday, addDays } from "@/components/date-range-picker";
import { cn } from "@/lib/utils";

// This page renders nothing it has not been handed by lib/analytics-stats —
// the same functions the Analytics page calls, with every filter left wide
// open. If a number here disagrees with Analytics, the cause is the range,
// never the arithmetic.

type Props = {
  profiles: any[];
  snapshots: any[];
  conversions: any[];
  ofStats: any[];
  models: any[];
  tags: any[];
  reelDailyDeltas: any[];
  minDate: string;
};

const RANGES = [
  { key: "yesterday", label: "Yesterday", days: 0 },
  { key: "7d", label: "7 Days", days: 6 },
  { key: "30d", label: "30 Days", days: 29 },
] as const;

function formatNumber(n: number) {
  return new Intl.NumberFormat("en-US").format(Math.round(n || 0));
}

function formatCompact(n: number) {
  const v = Math.round(n || 0);
  if (v >= 1_000_000) return (v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1).replace(/\.0$/, "") + "M";
  if (v >= 10_000) return Math.round(v / 1000) + "K";
  return formatNumber(v);
}

export function SimpleOverviewClient({
  profiles, snapshots: snapshotsInitial, conversions: conversionsInitial,
  ofStats: ofStatsInitial, models, tags, reelDailyDeltas: reelDailyDeltasInitial,
}: Props) {
  // Same two-stage load as Analytics: the server sends a short recent window so
  // the page paints immediately, the full history arrives in the background.
  const [snapshots, setSnapshots] = useState(snapshotsInitial);
  const [conversions, setConversions] = useState(conversionsInitial);
  const [ofStats, setOfStats] = useState(ofStatsInitial);
  const [reelDailyDeltas, setReelDailyDeltas] = useState(reelDailyDeltasInitial);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [rangeKey, setRangeKey] = useState<typeof RANGES[number]["key"]>("yesterday");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/analytics/history")
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`history ${r.status}`))))
      .then(d => {
        if (cancelled) return;
        setSnapshots(d.snapshots || []);
        setConversions(d.conversions || []);
        setOfStats(d.ofStats || []);
        setReelDailyDeltas(d.reelDailyDeltas || []);
      })
      .catch(err => console.error("[simple-overview] history load failed:", err))
      .finally(() => { if (!cancelled) setHistoryLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const dateRange = useMemo(() => {
    const yesterday = addDays(localToday(), -1);
    const days = RANGES.find(r => r.key === rangeKey)!.days;
    return { from: addDays(yesterday, -days), to: yesterday };
  }, [rangeKey]);

  const { filteredProfileIds, profileNameMap } = useMemo(
    () => selectProfiles({
      profiles, tags, filterPlatform: "",
      selectedModels: null, selectedGroups: null, selectedProfiles: null, selectedTags: [],
    }),
    [profiles, tags]
  );

  const { snapshotsByDateProfile, conversionsByDateProfile, reelDeltasByDateProfile, availableDates } = useMemo(
    () => indexTimeSeries({ snapshots, conversions, reelDailyDeltas }),
    [snapshots, conversions, reelDailyDeltas]
  );

  const { datesInRange, dateBeforeRange } = useMemo(
    () => resolveRange(availableDates, dateRange),
    [availableDates, dateRange]
  );

  const stats = useMemo(() => computeStats({
    snapshotsByDateProfile, conversionsByDateProfile, reelDeltasByDateProfile,
    availableDates, datesInRange, dateBeforeRange, filteredProfileIds, profileNameMap,
    ofStats, profiles, models,
    selectedModels: null, selectedGroups: null, selectedProfiles: null,
    selectedTags: [], filterPlatform: "",
  }), [snapshotsByDateProfile, conversionsByDateProfile, reelDeltasByDateProfile, availableDates, datesInRange, dateBeforeRange, filteredProfileIds, profileNameMap, ofStats, profiles, models]);

  const perModel = useMemo(() => perModelTotals(stats, profiles, models), [stats, profiles, models]);

  const rangeLabel = datesInRange.length === 0
    ? "no data"
    : datesInRange.length === 1
      ? new Date(datesInRange[0] + "T12:00:00Z").toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" })
      : `${new Date(datesInRange[0] + "T12:00:00Z").toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" })} – ${new Date(datesInRange[datesInRange.length - 1] + "T12:00:00Z").toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" })}`;

  return (
    <div className="min-h-screen bg-[#13132a] text-slate-100">
      <div className="mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-10 space-y-5 md:space-y-7">

        {/* On a phone the title and the range switch each get their own row —
            side by side the heading wraps and shoves the buttons out of line. */}
        <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div>
            <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-white">Simple Overview</h1>
            <p className="text-xs md:text-sm text-slate-400 mt-0.5">{rangeLabel}</p>
          </div>
          <div className="flex rounded-lg bg-[#1a1a2e] border border-[#2d2d4a] p-0.5 shrink-0 self-stretch sm:self-auto">
            {RANGES.map(r => (
              <button
                key={r.key}
                onClick={() => setRangeKey(r.key)}
                className={cn(
                  "flex-1 sm:flex-none px-2.5 md:px-3 py-1.5 text-[11px] md:text-xs font-medium rounded-md transition-colors",
                  rangeKey === r.key
                    ? "bg-[#d4a820] text-[#13132a]"
                    : "text-slate-400 hover:text-slate-200"
                )}
              >
                {r.label}
              </button>
            ))}
          </div>
        </header>

        {/* Hero: new subscribers. No free/paid split — everything here is free. */}
        <section className="rounded-2xl border border-[#2d2d4a] bg-[#1a1a2e] px-5 py-6 md:px-8 md:py-8">
          <div className="text-[11px] md:text-xs font-medium uppercase tracking-[0.14em] text-slate-400">
            New Subscribers
          </div>
          <div className="mt-2 flex items-baseline gap-3 md:gap-4">
            <span className="text-5xl md:text-7xl font-bold leading-none tabular-nums text-[#e8c347]">
              {formatNumber(stats.totalNewSubsDisplay)}
            </span>
            <span className="text-sm md:text-base text-slate-400">
              {datesInRange.length > 1 ? `over ${datesInRange.length} days` : "total"}
            </span>
          </div>
          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1.5 text-xs md:text-sm text-slate-400">
            <span>{formatNumber(stats.deltaViews)} views</span>
            <span>{formatNumber(stats.totalLinkClicks)} link clicks</span>
            <span>{perModel.length} active {perModel.length === 1 ? "model" : "models"}</span>
          </div>
        </section>

        <section className="space-y-2.5 md:space-y-3">
          <h2 className="text-sm font-semibold text-slate-300 px-0.5">By model</h2>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 md:gap-3">
            {perModel.map(m => (
              <div
                key={m.id}
                className="rounded-xl border border-[#2d2d4a] bg-[#1a1a2e] px-4 py-4 md:px-5 md:py-[1.15rem] flex items-center justify-between gap-4 transition-colors hover:border-[#3d3d5f]"
              >
                <span className="text-base md:text-lg font-medium text-white truncate min-w-0" title={m.name}>
                  {m.name}
                </span>
                <div className="text-right shrink-0">
                  <div className="text-xl md:text-2xl font-bold leading-tight tabular-nums text-[#e8c347]">
                    {formatCompact(m.views)}
                    <span className="ml-1.5 text-[11px] md:text-xs font-normal text-slate-500">views</span>
                  </div>
                  <div className="text-xs md:text-sm text-slate-400 tabular-nums mt-0.5">
                    {formatNumber(m.totalSubs)} subs
                  </div>
                </div>
              </div>
            ))}
          </div>

          {perModel.length === 0 && (
            <div className="rounded-xl border border-[#2d2d4a] bg-[#1a1a2e] px-5 py-10 text-center text-sm text-slate-400">
              {historyLoading ? "Loading…" : "No model has tracked views in this range."}
            </div>
          )}
        </section>

        <p className="text-[11px] text-slate-500 px-0.5 pb-2">
          Same figures as the Analytics tab — views and total subs, all models and profiles included.
          {historyLoading && " · loading full history…"}
        </p>
      </div>
    </div>
  );
}
