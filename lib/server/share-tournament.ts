import { getArchive } from "@/lib/server/archive";
import {
  getTournamentCatalog,
  refreshTournamentRelativeDates,
} from "@/lib/server/tournament-source";
import type { TournamentSummary } from "@/lib/types";

export async function getShareTournament(
  id: string,
): Promise<TournamentSummary | undefined> {
  if (process.env.LEADCARD_FORCE_MOCK_DATA !== "true") {
    const saved = getArchive()
      .summaries()
      .find((item) => item.id === id);
    if (saved && saved.name !== `Tournament ${id}`)
      return refreshTournamentRelativeDates([saved])[0];
  }
  return (await getTournamentCatalog()).find((item) => item.id === id);
}
