# Upstream HTML selector audit

Checked against public `turniere.discgolf.de` pages captured on 13 December 2026. Regression inputs are the `redesign-*` files in `tests/fixtures/live`; scripts and unrelated page sections are omitted.

| Input | Selector or structure | Outcome |
| --- | --- | --- |
| Event list (`p=events`) | `#list_tournaments`, header labels, event links, status badges | Updated. The redesigned table has `Datum`, `Turnier`, `Austragungsort`; the old fixed name/venue/start/end column offsets no longer work. |
| Combined date | Visible date text in `Datum` | Updated. Multi-day ranges use an en dash; `data-search` holds only the start date. Both dates must come from visible text. |
| Event status | Badges inside the tournament name cell | Updated to follow the name column. Provisional and cancelled events remain excluded. |
| Event details (`sp=view`) | Table row labels `Spielerliste`, `Flights`, `Livescores` and their event links | Still valid. Minden links NRW-Pokal event 2776 from parent 2639. |
| Registered players (`sp=list-players`) | `#starterlist`, headers `Division`, `Spieler`, `Verein` | Still valid. Registration and club parsing are covered with a current capture. |
| Live scoring (`sp=live`) | `#livescoring_`, paired `thead`/`tbody`, `th_name`, `th_hole`, grouped player rows | Still valid. Minden capture yields 40 players with two 12-hole rounds; the leader's identity, division, rank and completion are checked. |
| Round navigation | `.lso_btn_navigation[data-target-element='round']` | Still valid. Current capture exposes rounds 1 and 2, plus aggregate view 99; same-day status resolves to finished. Used by live-store and the capture script as well. |
| Official results (`sp=list-results`) | `table[id^='results_layout_']`, named headers and final totals | Still valid on the completed Hemer event; finalization parsing is covered with a current capture. Minden's official result submission is separate from its published live scoreboard. |
| Capture title | First `h3` | Still valid on the Minden live page. |

Legacy listing fixtures remain supported. These checks cover source parsing; a deployment is still required before production discovery uses the fix.
