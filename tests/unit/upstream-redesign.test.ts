import { readFileSync } from "node:fs";
import { load } from "cheerio";
import { afterEach, expect, it, vi } from "vitest";
import { parseOfficialResults } from "@/lib/server/reporting/official-results";
import { scrapeSnapshot } from "@/lib/server/scraper";
import {
  getTournamentCatalog,
  parsePlayerClubs,
  parseRegisteredPlayers,
  parseSubEvents,
} from "@/lib/server/tournament-source";

const fixture = (name: string) =>
  readFileSync(`tests/fixtures/live/redesign-${name}.html`, "utf8");
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  globalThis.leadcardTournamentCatalogCache = undefined;
  globalThis.leadcardTournamentCatalogPromise = undefined;
});

it.each([
  ["2026-12-12T12:00:00Z", "finished"],
  ["2026-12-13T12:00:00Z", "recent"],
])("discovers Minden and its NRW-Pokal on %s", async (now, status) => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(now));
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (url: string) =>
        new Response(
          url.includes("sp=view")
            ? fixture("minden-details")
            : url.includes("sp=live")
              ? fixture("minden-live")
              : fixture("listing-2026-12-13"),
        ),
    ),
  );
  const catalog = await getTournamentCatalog();
  expect(catalog.find((e) => e.id === "2639")).toMatchObject({
    name: "Westfalen-Tour 12 - Kanzlers Weide Minden",
    course: "Minden, NRW, Deutschland",
    startDate: "2026-12-12",
    endDate: "2026-12-12",
    status,
  });
  expect(catalog.find((e) => e.id === "2776")).toMatchObject({
    name: "NRW-Pokal 12 2026",
  });
  expect(catalog.some((e) => e.name.includes("Kallenhardt"))).toBe(false);
});

it("keeps multi-day ranges and excludes provisional events with the redesigned columns", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-04-18T12:00:00Z"));
  // This real multi-day row is provisional in the captured calendar. Remove
  // that badge to exercise date handling independently of status filtering.
  const $ = load(fixture("listing-2026-12-13"));
  $("a[href*='id=2716']").closest("tr").find(".badge").remove();
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (url: string) => new Response(url.includes("sp=") ? "" : $.html()),
    ),
  );
  const catalog = await getTournamentCatalog();
  expect(catalog.find((e) => e.id === "2716")).toMatchObject({
    startDate: "2027-04-17",
    endDate: "2027-04-18",
    course: expect.any(String),
  });
});

it("reads clubs, registrations and sub-events from redesigned pages", () => {
  const players = parseRegisteredPlayers(fixture("minden-players"), "2639");
  expect(players.find((p) => p.name === "Thomas Gerling")).toMatchObject({
    division: "WT-A",
    club: "TV Beckum e.V.",
  });
  expect(
    Object.keys(parsePlayerClubs(fixture("minden-players"))).length,
  ).toBeGreaterThan(0);
  expect(parseSubEvents(fixture("minden-details"), "2639")).toEqual([
    { id: "2776", name: "NRW-Pokal 12 2026" },
  ]);
});

it("reads complete live scorecards from the redesigned Minden scoreboard", () => {
  const snapshot = scrapeSnapshot(fixture("minden-live"));
  expect(snapshot.players.length).toBe(40);
  const leader = snapshot.players.find((p) => p.name === "Jan Suhrheinrich");
  expect(leader).toMatchObject({ division: "WT-A", rank: 1, thru: "F" });
  expect(leader?.rounds).toHaveLength(2);
  expect(leader?.rounds?.every((r) => r.holes.length === 12)).toBe(true);
});

it("reads official result tables from a completed event after the redesign", () => {
  expect(parseOfficialResults(fixture("hemer-results"), "2709").finalized).toBe(
    true,
  );
});
