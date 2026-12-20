import type { Archive } from "@/lib/server/archive";
import type {
  PlayerRound,
  PlayerSnapshot,
  TournamentSummary,
} from "@/lib/types";

export function syndikatMessages(
  tournament: TournamentSummary,
  players: PlayerSnapshot[],
) {
  const team = players
    .filter((player) => /\bsyndikat\b/i.test(player.club ?? ""))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
  const rounds = new Set(
    team.flatMap((player) => (player.rounds ?? []).map((round) => round.order)),
  );
  const messages: { key: string; content: string }[] = [];
  const link =
    "https://app.leadcard.de/de?tournamentId=" +
    encodeURIComponent(tournament.id);
  for (const order of [...rounds].sort((a, b) => a - b)) {
    const cards = team.map((player) =>
      player.rounds?.find((round) => round.order === order),
    );
    if (!cards.some((card) => card && card.thru !== 0)) continue;
    const add = (kind: string, title: string, lines: string[]) => {
      const header = tournament.name.slice(0, 250) + " · " + title;
      let content = header;
      let part = 0;
      const flush = () =>
        messages.push({
          key: [tournament.id, order, kind, part++].join(":"),
          content: content + "\n" + link,
        });
      for (const line of lines) {
        if (content.length + line.length + link.length + 2 > 2000) {
          flush();
          content = header;
        }
        content += "\n" + line;
      }
      flush();
    };
    add(
      "start",
      "Runde " + order + " gestartet",
      team.map((p) => p.name.slice(0, 200)),
    );
    if (!cards.every((card): card is PlayerRound => card?.thru === "F"))
      continue;
    add(
      "finish",
      "Runde " + order + " fürs Syndikat beendet",
      cards.map((card, index) => {
        const player = team[index];
        const strokes = card.holes.reduce(
          (total, hole) => total + (hole.score ?? 0),
          0,
        );
        const par = card.scoreToPar;
        return (
          player.name.slice(0, 200) +
          " · " +
          strokes +
          " Würfe" +
          (par === null ? "" : " (" + (par > 0 ? "+" : "") + par + ")")
        );
      }),
    );
  }
  return messages;
}

export async function notifySyndikat(
  archive: Archive,
  id: string,
  url: string,
) {
  const state = archive.load(id);
  if (!state?.hasLiveData || state.tournament.status === "mock") return;
  for (const message of syndikatMessages(state.tournament, state.players)) {
    const now = Date.now();
    const claim = archive.db
      .prepare(`INSERT INTO syndikat_notifications(event_key, claimed_at)
      VALUES (?, ?) ON CONFLICT(event_key) DO UPDATE SET claimed_at = excluded.claimed_at
      WHERE sent = 0 AND claimed_at < ?`)
      .run(message.key, now, now - 60_000);
    if (!claim.changes) continue;
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: message.content,
          allowed_mentions: { parse: [] },
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error("Discord rejected notification");
    } catch {
      archive.db
        .prepare(
          "DELETE FROM syndikat_notifications WHERE event_key = ? AND claimed_at = ? AND sent = 0",
        )
        .run(message.key, now);
      throw new Error("Syndikat notification delivery failed");
    }
    archive.db
      .prepare(
        "UPDATE syndikat_notifications SET sent = 1 WHERE event_key = ? AND claimed_at = ?",
      )
      .run(message.key, now);
  }
}
