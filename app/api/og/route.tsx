import { ImageResponse } from "next/og";

import { type AppLocale, getDictionary, isValidLocale } from "@/lib/i18n";
import { getShareTournament } from "@/lib/server/share-tournament";
import type { TournamentSummary } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const requestedLocale = searchParams.get("locale") ?? "en";
  const locale: AppLocale = isValidLocale(requestedLocale)
    ? requestedLocale
    : "en";
  const dictionary = getDictionary(locale);
  const tournamentId = searchParams.get("tournamentId");
  let tournament: TournamentSummary | undefined;

  if (tournamentId) {
    try {
      tournament = await getShareTournament(tournamentId);
    } catch {
      tournament = undefined;
    }
  }

  if (tournament) {
    const de = locale === "de";
    const date = tournament.startDate && new Date(tournament.startDate);
    const dateLabel =
      date && Number.isFinite(date.getTime())
        ? new Intl.DateTimeFormat(locale, {
            day: "numeric",
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          }).format(date)
        : "";
    const status = {
      finished: de ? "Endstand" : "Final standings",
      recent: de ? "Ergebnisse" : "Results",
      live: "Live",
      today: de ? "Heute" : "Today",
      upcoming: de ? "Demnächst" : "Upcoming",
      tomorrow: de ? "Morgen" : "Tomorrow",
      mock: "Demo",
    }[tournament.status];
    return new ImageResponse(
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          width: "100%",
          height: "100%",
          padding: "48px 64px",
          background: "#101820",
          color: "#f6f7f2",
          borderLeft: "16px solid #c6f36a",
          justifyContent: "space-between",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            fontSize: 28,
          }}
        >
          <span style={{ color: "#c6f36a", letterSpacing: 3 }}>LEADCARD</span>
          <span
            style={{
              background: "#c6f36a",
              color: "#101820",
              padding: "8px 20px",
              borderRadius: 8,
            }}
          >
            {status}
          </span>
        </div>
        <div
          style={{
            display: "flex",
            fontWeight: 700,
            fontSize:
              tournament.name.length > 95
                ? 47
                : tournament.name.length > 55
                  ? 60
                  : 78,
            lineHeight: 1.07,
            letterSpacing: -2,
          }}
        >
          {tournament.name}
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: "2px solid #455451",
            paddingTop: 22,
            fontSize: 30,
          }}
        >
          <span>{tournament.course}</span>
          <span style={{ color: "#c6f36a" }}>{dateLabel}</span>
        </div>
      </div>,
      { width: 1200, height: 630 },
    );
  }
  const title = "Leadcard";
  const subtitle = dictionary.meta.description;
  const context = dictionary.app.title.toLocaleUpperCase(locale);

  return new ImageResponse(
    <div
      style={{
        alignItems: "stretch",
        background: "#101820",
        color: "#f6f7f2",
        display: "flex",
        flexDirection: "column",
        fontFamily: "Arial, sans-serif",
        height: "100%",
        justifyContent: "space-between",
        padding: "72px 80px",
        position: "relative",
        width: "100%",
      }}
    >
      <div
        style={{
          background: "#c6f36a",
          borderRadius: 999,
          height: 420,
          opacity: 0.12,
          position: "absolute",
          right: -70,
          top: -180,
          width: 420,
        }}
      />
      <div
        style={{
          alignItems: "center",
          color: "#c6f36a",
          display: "flex",
          fontSize: 28,
          fontWeight: 700,
          letterSpacing: 2,
        }}
      >
        <span
          style={{
            alignItems: "center",
            background: "#c6f36a",
            borderRadius: 14,
            color: "#101820",
            display: "flex",
            fontSize: 30,
            height: 54,
            justifyContent: "center",
            marginRight: 16,
            width: 54,
          }}
        >
          L
        </span>
        LEADCARD
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <div
          style={{
            color: "#c6f36a",
            fontSize: 22,
            fontWeight: 700,
            letterSpacing: 3,
          }}
        >
          {context}
        </div>
        <div
          style={{
            display: "flex",
            fontSize: title.length > 54 ? 48 : 64,
            fontWeight: 700,
            letterSpacing: -1.5,
            lineHeight: 1.12,
            maxWidth: 1030,
          }}
        >
          {title}
        </div>
        <div style={{ color: "#b4c0bd", display: "flex", fontSize: 30 }}>
          {subtitle}
        </div>
      </div>
      <div style={{ color: "#b4c0bd", display: "flex", fontSize: 23 }}>
        {dictionary.app.tagline}
      </div>
    </div>,
    {
      height: 630,
      width: 1200,
    },
  );
}
