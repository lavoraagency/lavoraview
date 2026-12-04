"use client";

import { useState, useMemo, useEffect } from "react";
import { selectProfiles, indexTimeSeries, resolveRange, computeStats, perModelTotals } from "@/lib/analytics-stats";
import { DateRangePicker, type DateRange, localToday, addDays } from "@/components/date-range-picker";
import { ChevronLeft, ChevronRight } from "lucide-react";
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

// The sidebar's active-item gradient, used as a text fill so the headline
// numbers carry the same gold as the navigation instead of a flat swatch.
const GOLD_TEXT = "bg-gold-gradient bg-clip-text text-transparent";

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
  minDate: minDateProp,
}: Props) {
  // Same two-stage load as Analytics: the server sends a short recent window so
  // the page paints immediately, the full history arrives in the background.
  const [snapshots, setSnapshots] = useState(snapshotsInitial);
  const [conversions, setConversions] = useState(conversionsInitial);
  const [ofStats, setOfStats] = useState(ofStatsInitial);
  const [reelDailyDeltas, setReelDailyDeltas] = useState(reelDailyDeltasInitial);
  const [historyLoading, setHistoryLoading] = useState(true);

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

  // Same picker, same default and same clamping as the Analytics tab — it is
  // literally the same component, only in its dark tone.
  const [dateRange, setDateRange] = useState<DateRange>(() => {
    const yesterday = addDays(localToday(), -1);
    return { from: yesterday, to: yesterday };
  });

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

  const minDate = minDateProp || availableDates[0] || localToday();
  const maxDate = localToday();

  useEffect(() => {
    if (availableDates.length > 0) {
      const first = availableDates[0];
      const last = availableDates[availableDates.length - 1];
      if (dateRange.from > last || dateRange.to < first) {
        setDateRange({ from: last, to: last });
      }
    }
  }, [availableDates]);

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

        {/* On a phone the title and the date filter each get their own row —
            side by side the heading wraps and shoves the controls out of line. */}
        <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div>
            <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-white">Simple Overview</h1>
            <p className="text-xs md:text-sm text-slate-400 mt-0.5">{rangeLabel}</p>
          </div>

          {/* The Analytics tab's date filter, unchanged: step back/forward by
              the length of the current range, with the shared picker between. */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => {
                const from = new Date(dateRange.from + "T00:00:00");
                const to = new Date(dateRange.to + "T00:00:00");
                const days = Math.round((to.getTime() - from.getTime()) / (1000 * 60 * 60 * 24)) + 1;
                const newTo = addDays(dateRange.from, -1);
                const newFrom = addDays(dateRange.from, -days);
                if (newFrom >= minDate) setDateRange({ from: newFrom, to: newTo });
              }}
              className="flex items-center px-2 py-2 text-slate-400 bg-[#1a1a2e] border border-[#2d2d4a] rounded-lg hover:border-[#3d3d5f] hover:text-slate-200 transition-colors"
              aria-label="Previous range"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <DateRangePicker
              range={dateRange}
              onChange={setDateRange}
              minDate={minDate}
              maxDate={maxDate}
              tone="dark"
            />

            <button
              onClick={() => {
                const from = new Date(dateRange.from + "T00:00:00");
                const to = new Date(dateRange.to + "T00:00:00");
                const days = Math.round((to.getTime() - from.getTime()) / (1000 * 60 * 60 * 24)) + 1;
                const newFrom = addDays(dateRange.to, 1);
                const newTo = addDays(dateRange.to, days);
                if (newTo <= maxDate) setDateRange({ from: newFrom, to: newTo });
              }}
              className="flex items-center px-2 py-2 text-slate-400 bg-[#1a1a2e] border border-[#2d2d4a] rounded-lg hover:border-[#3d3d5f] hover:text-slate-200 transition-colors"
              aria-label="Next range"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Hero: the two numbers that matter, at the same weight. No free/paid
            split — everything here is free. */}
        <section className="rounded-2xl border border-[#2d2d4a] bg-[#1a1a2e] px-5 py-6 md:px-8 md:py-8">
          <div className="grid grid-cols-2 gap-4 md:gap-10">
            <div>
              <div className="text-[11px] md:text-xs font-medium uppercase tracking-[0.14em] text-slate-400">
                New Subscribers
              </div>
              <div className={cn("mt-2 text-4xl sm:text-5xl md:text-7xl font-medium tracking-tight leading-none tabular-nums", GOLD_TEXT)}>
                {formatNumber(stats.totalNewSubsDisplay)}
              </div>
            </div>
            <div className="sm:border-l sm:border-[#2d2d4a] sm:pl-6 md:pl-10">
              <div className="text-[11px] md:text-xs font-medium uppercase tracking-[0.14em] text-slate-400">
                Views
              </div>
              <div className={cn("mt-2 text-4xl sm:text-5xl md:text-7xl font-medium tracking-tight leading-none tabular-nums", GOLD_TEXT)}>
                {formatCompact(stats.deltaViews)}
              </div>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-x-6 gap-y-1.5 text-xs md:text-sm text-slate-400 border-t border-[#2d2d4a] pt-4">
            <span>{formatNumber(stats.totalLinkClicks)} link clicks</span>
            <span>{perModel.length} active {perModel.length === 1 ? "account" : "accounts"}</span>
            {datesInRange.length > 1 && <span>{datesInRange.length} days</span>}
          </div>
        </section>

        <section className="space-y-2.5 md:space-y-3">
          <h2 className="text-sm font-semibold text-slate-300 px-0.5">By account</h2>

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
                  <div className="text-xl md:text-2xl font-medium tracking-tight leading-tight tabular-nums">
                    <span className={GOLD_TEXT}>{formatCompact(m.views)}</span>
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
              {historyLoading ? "Loading…" : "No account has tracked views in this range."}
            </div>
          )}
        </section>

        <p className="text-[11px] text-slate-500 px-0.5 pb-2">
          Same figures as the Analytics tab — views and total subs, all accounts and profiles included.
          {historyLoading && " · loading full history…"}
        </p>
      </div>
    </div>
  );
}
