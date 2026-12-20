import { getArchive } from "@/lib/server/archive";
import { collectTournament } from "@/lib/server/live-store";
import { reportServerError } from "@/lib/server/report-error";
import { generateAutomaticReport } from "@/lib/server/reporting/automatic";
import {
  generateAutomaticRatingsReport,
  type RatingsReportOutcome,
} from "@/lib/server/reporting/automatic-ratings";
import { fetchOfficialResults } from "@/lib/server/reporting/official-results";
import { savePostEventFactSheet } from "@/lib/server/reporting/post-event-results";
import { fetchRatingsSnapshot } from "@/lib/server/reporting/ratings-client";
import { notifySyndikat } from "@/lib/server/syndikat-notifications";
import { getTournamentCatalog } from "@/lib/server/tournament-source";
import type { TournamentSummary } from "@/lib/types";

export const COLLECTION_INTERVAL_MS = 25_000;
export const POST_EVENT_RESULTS_INTERVAL_MS = 6 * 60 * 60 * 1_000;
export const WEEKEND_POST_EVENT_RESULTS_INTERVAL_MS = 60 * 60 * 1_000;
export const RATINGS_POLL_INTERVAL_MS = 6 * 60 * 60 * 1_000;

function postEventResultsInterval(now: Date) {
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Berlin",
    weekday: "short",
  }).format(now);
  return weekday === "Sat" || weekday === "Sun"
    ? WEEKEND_POST_EVENT_RESULTS_INTERVAL_MS
    : POST_EVENT_RESULTS_INTERVAL_MS;
}

type CollectorDependencies = {
  catalog: () => Promise<TournamentSummary[]>;
  pending?: () => string[];
  collect: (id: string, final?: boolean) => Promise<void>;
  notifyTeam?: (id: string) => Promise<void>;
  checkAutomaticReport?: (tournamentId: string) => Promise<void>;
  checkAutomaticRatingsReport?: () => Promise<RatingsReportOutcome | undefined>;
  sweepRecentResults?: (tournamentId: string) => Promise<void>;
  pollRatings?: () => Promise<void>;
  lastRatingsPollAt?: () => string | null;
  onError: (error: unknown, tournamentId?: string) => void;
};

export function createCollector(dependencies: CollectorDependencies) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let running = false;
  const pending = new Set(dependencies.pending?.() ?? []);
  let lastSuccessAt: string | null = null;
  let lastPostEventSweepAt = 0;
  let lastPostEventSweepCompletedAt: string | null = null;
  let lastRatingsPollAttemptAt: string | null = null;
  let ratingsPollStatus: "idle" | "running" | "succeeded" | "failed" = "idle";
  let lastRatingsReportSweepAt: string | null = null;
  let lastRatingsReportSweepCompletedAt: string | null = null;
  let ratingsReportStatus:
    | RatingsReportOutcome
    | "idle"
    | "running"
    | "succeeded"
    | "failed" = "idle";
  const tick = async () => {
    if (running || stopped) return;
    running = true;
    try {
      const catalog = await dependencies.catalog();
      const active = catalog.filter(
        (t) => t.status === "live" || t.status === "today",
      );
      const activeIds = new Set(active.map((t) => t.id));
      for (const id of activeIds) pending.add(id);
      const queue = [...pending];
      let failed = false;
      // Limit upstream concurrency; failure of one tournament does not stop others.
      await Promise.all(
        Array.from({ length: Math.min(3, queue.length) }, async () => {
          while (!stopped && queue.length) {
            const id = queue.shift();
            if (!id) break;
            try {
              await dependencies.collect(id, !activeIds.has(id));
              try {
                await dependencies.checkAutomaticReport?.(id);
              } finally {
                await dependencies.notifyTeam?.(id);
              }
              if (!activeIds.has(id)) pending.delete(id);
            } catch (error) {
              failed = true;
              dependencies.onError(error, id);
            }
          }
        }),
      );
      if (
        dependencies.sweepRecentResults &&
        Date.now() - lastPostEventSweepAt >=
          postEventResultsInterval(new Date())
      ) {
        lastPostEventSweepAt = Date.now();
        const recent = catalog.filter(
          (tournament) => tournament.status === "recent",
        );
        const queue = [...recent];
        await Promise.all(
          Array.from({ length: Math.min(2, queue.length) }, async () => {
            while (!stopped && queue.length) {
              const tournament = queue.shift();
              if (!tournament) break;
              try {
                await dependencies.sweepRecentResults?.(tournament.id);
              } catch (error) {
                failed = true;
                dependencies.onError(error, tournament.id);
              }
            }
          }),
        );
        lastPostEventSweepCompletedAt = new Date().toISOString();
      }
      if (dependencies.pollRatings) {
        const lastPollAt = dependencies.lastRatingsPollAt?.();
        const due =
          !lastPollAt ||
          Date.now() - Date.parse(lastPollAt) >= RATINGS_POLL_INTERVAL_MS;
        const berlinWeekday = new Intl.DateTimeFormat("en-US", {
          timeZone: "Europe/Berlin",
          weekday: "short",
        }).format(new Date());
        if (due && ["Mon", "Tue", "Wed"].includes(berlinWeekday)) {
          lastRatingsPollAttemptAt = new Date().toISOString();
          ratingsPollStatus = "running";
          try {
            await dependencies.pollRatings();
            ratingsPollStatus = "succeeded";
          } catch (error) {
            ratingsPollStatus = "failed";
            failed = true;
            dependencies.onError(error);
          }
        }
      }
      if (dependencies.checkAutomaticRatingsReport) {
        lastRatingsReportSweepAt = new Date().toISOString();
        ratingsReportStatus = "running";
        try {
          ratingsReportStatus =
            (await dependencies.checkAutomaticRatingsReport()) ?? "succeeded";
          lastRatingsReportSweepCompletedAt = new Date().toISOString();
        } catch (error) {
          ratingsReportStatus = "failed";
          failed = true;
          dependencies.onError(error);
        }
      }
      if (!failed) lastSuccessAt = new Date().toISOString();
    } catch (error) {
      dependencies.onError(error);
    } finally {
      running = false;
    }
  };
  const schedule = async () => {
    await tick();
    if (!stopped) {
      timer = setTimeout(schedule, COLLECTION_INTERVAL_MS);
      timer.unref?.();
    }
  };
  return {
    tick,
    start() {
      if (!timer && !running && !stopped) void schedule();
    },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
    status() {
      return {
        running,
        lastSuccessAt,
        lastPostEventSweepAt:
          lastPostEventSweepAt > 0
            ? new Date(lastPostEventSweepAt).toISOString()
            : null,
        lastPostEventSweepCompletedAt,
        lastRatingsPollAttemptAt,
        ratingsPollStatus,
        lastRatingsReportSweepAt,
        lastRatingsReportSweepCompletedAt,
        ratingsReportStatus,
      };
    },
  };
}

declare global {
  var leadcardCollector: ReturnType<typeof createCollector> | undefined;
}

export function startCollector() {
  if (
    globalThis.leadcardCollector ||
    process.env.LEADCARD_FORCE_MOCK_DATA === "true" ||
    process.env.LEADCARD_COLLECTOR_ENABLED === "false"
  )
    return;
  getArchive(); // Fail startup if durable storage cannot be opened/migrated.
  globalThis.leadcardCollector = createCollector({
    catalog: getTournamentCatalog,
    collect: collectTournament,
    notifyTeam: async (id) => {
      const url = process.env.SYNDIKAT_START_WEBHOOK_URL;
      if (url) await notifySyndikat(getArchive(), id, url);
    },
    checkAutomaticReport: async (tournamentId) => {
      if (process.env.LEADCARD_AUTO_REPORTS_ENABLED !== "true") return;
      savePostEventFactSheet(tournamentId);
      await generateAutomaticReport(tournamentId);
    },
    checkAutomaticRatingsReport: generateAutomaticRatingsReport,
    sweepRecentResults: async (tournamentId) => {
      // Capture one last scorecard snapshot before resolving official results.
      await collectTournament(tournamentId, true);
      let results = null;
      try {
        results = await fetchOfficialResults(tournamentId);
      } catch (error) {
        console.info(
          "Official results are not available; checking scorecards",
          {
            tournamentId,
            error: error instanceof Error ? error.message : String(error),
          },
        );
      }
      const outcome = savePostEventFactSheet(
        tournamentId,
        results?.finalized ? results : null,
      );
      if (outcome === "saved")
        console.info("Saved post-event fact sheet", tournamentId);
      await generateAutomaticReport(tournamentId);
    },
    lastRatingsPollAt: () => getArchive().lastRatingsPollAt(),
    pollRatings: async () => {
      const archive = getArchive();
      const snapshot = await fetchRatingsSnapshot();
      const previous = archive.latestRatingsSnapshot();
      const saved = archive.saveRatingsSnapshot(
        snapshot.payload,
        snapshot.contentHash,
      );
      archive.markRatingsPolled();
      if (
        previous?.contentHash !== saved?.contentHash &&
        saved?.contentHash === snapshot.contentHash
      ) {
        console.info("Saved ratings snapshot", {
          itemCount: snapshot.itemCount,
          contentHash: snapshot.contentHash,
        });
      }
    },
    pending: () =>
      getArchive()
        .summaries()
        .filter((t) => t.status === "live" || t.status === "today")
        .map((t) => t.id),
    onError(error, tournamentId) {
      console.error(
        "Archive collection failed",
        tournamentId ?? "catalog",
        error,
      );
      reportServerError(
        error,
        "archive-collector",
        tournamentId ? { "tournament.id": tournamentId } : {},
      );
    },
  });
  globalThis.leadcardCollector.start();
  process.once("SIGTERM", () => globalThis.leadcardCollector?.stop());
  process.once("SIGINT", () => globalThis.leadcardCollector?.stop());
}
