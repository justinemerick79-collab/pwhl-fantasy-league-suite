/**
 * Parsers for the outside stat pages. Each returns common rows:
 *   { source, league, season, team, name, normName, position (F/D/G), rawPosition, class,
 *     sourcePlayerId, gp, g, a, pim, sog, plusMinus, ppg, shg, blocks,
 *     goalie fields when position G: wins, losses, ga, saves, shotsAgainst, shutouts, minutes }
 * `season` is the hockey season label ("2025-26"). Columns are found by header text, so a
 * re-ordered table still parses; a renamed column parses as 0 and the sanity guard in
 * sync.js catches a page that stops parsing.
 */
const { tableRows, num } = require("./html");
const { normName, firstLast, posFamily } = require("./names");

const slug = (s) => normName(s).replace(/ /g, "-");

function base(source, league, season, team, name, rawPos, extra = {}) {
  return {
    source, league, season, team, name, normName: normName(name),
    position: posFamily(rawPos), rawPosition: String(rawPos || ""),
    gp: 0, g: 0, a: 0, pim: 0, sog: 0, plusMinus: 0, ppg: 0, shg: 0, blocks: 0,
    ...extra,
  };
}

/** Column index by header text (case-insensitive, first match of any alias). */
function indexer(headerCells) {
  const h = headerCells.map(c => c.toLowerCase().trim());
  return (...aliases) => {
    for (const a of aliases) { const i = h.indexOf(a.toLowerCase()); if (i >= 0) return i; }
    return -1;
  };
}
const at = (cells, i) => (i >= 0 ? cells[i] : "");

/** "2025-26" from a two-digit end year (26). */
function seasonFromEndYear(yy) {
  const end = 2000 + Number(yy);
  return `${end - 1}-${String(end).slice(2)}`;
}

// ── College Hockey Inc. (NCAA Division I women) ──────────────────────────────────────

/** natplayer{YY}.php → skater rows. */
function parseChiSkaters(html, season) {
  const out = [];
  let col = null;
  for (const r of tableRows(html)) {
    if (r.header) { if (r.cells.some(c => c.toLowerCase() === "gp")) col = indexer(r.cells); continue; }
    if (!col) continue;
    const name = at(r.cells, col("Name"));
    if (!name) continue;
    const id = (r.html.match(/\/players\/career\/(\d+)/) || [])[1] || null;
    out.push(base("ncaa", "NCAA", season, at(r.cells, col("Team")), name, at(r.cells, col("Pos.", "Pos")), {
      class: at(r.cells, col("Yr")), sourcePlayerId: id,
      gp: num(at(r.cells, col("GP"))), g: num(at(r.cells, col("G"))), a: num(at(r.cells, col("A"))),
      pim: num(at(r.cells, col("PIM"))), sog: num(at(r.cells, col("Shots"))), plusMinus: num(at(r.cells, col("+/-"))),
      ppg: num(at(r.cells, col("PPG"))), shg: num(at(r.cells, col("SHG"))), blocks: num(at(r.cells, col("Blk"))),
    }));
  }
  return out;
}

/** natgoalie{YY}.php → goalie rows. */
function parseChiGoalies(html, season) {
  const out = [];
  let col = null;
  for (const r of tableRows(html)) {
    if (r.header) { if (r.cells.some(c => c.toLowerCase() === "sv%")) col = indexer(r.cells); continue; }
    if (!col) continue;
    const name = at(r.cells, col("Name"));
    if (!name) continue;
    const id = (r.html.match(/\/players\/career\/(\d+)/) || [])[1] || null;
    const saves = num(at(r.cells, col("SV"))), ga = num(at(r.cells, col("GA")));
    out.push(base("ncaa", "NCAA", season, at(r.cells, col("Team")), name, "G", {
      class: at(r.cells, col("Yr")), sourcePlayerId: id,
      gp: num(at(r.cells, col("GP"))), wins: num(at(r.cells, col("W"))), losses: num(at(r.cells, col("L"))),
      ga, saves, shotsAgainst: saves + ga, shutouts: num(at(r.cells, col("SO"))), minutes: num(at(r.cells, col("MIN"))),
    }));
  }
  return out;
}

// ── Olympedia (Olympic women's tournament) ───────────────────────────────────────────

/** "1-07:49" (h-mm:ss) or "67:49" → minutes. */
function olyMinutes(s) {
  const m = String(s || "").match(/^(?:(\d+)-)?(\d+):(\d+)$/);
  return m ? Number(m[1] || 0) * 60 + Number(m[2]) + Number(m[3]) / 60 : 0;
}

function parseOlympedia(html, season, games) {
  const out = [];
  let col = null, nation = "";
  for (const r of tableRows(html)) {
    if (r.header) { col = r.cells.some(c => c === "GP") && r.cells.includes("Goals") ? indexer(r.cells) : null; continue; }
    if (!col) continue;
    const isTeamRow = /accordion-toggle/.test(r.html);
    if (isTeamRow) { nation = at(r.cells, col("NOC")) || at(r.cells, col("Team")); continue; }
    const name = at(r.cells, col("Team"));
    const id = (r.html.match(/\/athletes\/(\d+)/) || [])[1];
    if (!name || !id) continue;
    const pos = at(r.cells, col("Pos"));
    const fam = posFamily(pos.startsWith("Goal") ? "G" : pos);
    const extra = {
      class: "", sourcePlayerId: id, games,
      gp: num(at(r.cells, col("GP"))), g: num(at(r.cells, col("Goals"))), a: num(at(r.cells, col("Assists"))),
      pim: num(at(r.cells, col("Penalties in Minutes (PIM)", "PIM"))), plusMinus: num(at(r.cells, col("+/-"))),
      sog: num(at(r.cells, col("Shots-on-Goal"))),
    };
    if (fam === "G") {
      const saves = num(at(r.cells, col("Saves")));
      const rawPct = parseFloat(String(at(r.cells, col("Save %"))).replace("%", "")) || 0;
      const pct = rawPct > 1 ? rawPct / 100 : rawPct; // "98.0%" or "0.980"
      const shotsAgainst = pct > 0 ? Math.round(saves / pct) : saves;
      Object.assign(extra, { saves, shotsAgainst, ga: shotsAgainst - saves, minutes: Math.round(olyMinutes(at(r.cells, col("TP")))), sog: 0 });
    }
    out.push(base("olympics", "Olympics", season, nation, name, fam, extra));
  }
  return out;
}

// ── swehockey (SDHL, Sweden) — Teams/Info/PlayersByTeam/{competitionId} ───────────────

function parseSwehockeyTeams(html, season) {
  const out = [];
  let team = "", mode = null, col = null;
  for (const r of tableRows(html)) {
    const joined = r.cells.join("|");
    if (r.cells.includes("[Top]")) {
      const i = r.cells.indexOf("[Top]");
      team = [...r.cells.slice(0, i)].reverse().find(c => c) || team;
      continue;
    }
    if (/Playing Statistics/.test(joined)) { mode = "skater"; col = null; continue; }
    if (/Goalkeeping Statistics/.test(joined)) { mode = "goalie"; col = null; continue; }
    if (r.header) { col = indexer(r.cells); continue; }
    if (!col || !mode) continue;
    const raw = at(r.cells, col("Name"));
    if (!raw || !/,/.test(raw)) continue;
    const name = firstLast(raw);
    if (mode === "skater") {
      if (posFamily(at(r.cells, col("Pos"))) === "G") continue; // goalies' skater lines; their stats come from the goalie table
      out.push(base("sdhl", "SDHL", season, team, name, at(r.cells, col("Pos")), {
        class: "", sourcePlayerId: null,
        gp: num(at(r.cells, col("GP"))), g: num(at(r.cells, col("G"))), a: num(at(r.cells, col("A"))),
        pim: num(at(r.cells, col("PIM"))), plusMinus: num(at(r.cells, col("+/-"))), ppg: num(at(r.cells, col("PPG"))),
        shg: num(at(r.cells, col("SHG"))), sog: num(at(r.cells, col("SOG"))),
      }));
    } else {
      const saves = num(at(r.cells, col("SVS"))), ga = num(at(r.cells, col("GA")));
      out.push(base("sdhl", "SDHL", season, team, name, "G", {
        class: "", sourcePlayerId: null,
        gp: num(at(r.cells, col("GPI"))), wins: num(at(r.cells, col("W"))), losses: num(at(r.cells, col("L"))),
        ga, saves, shotsAgainst: saves + ga, shutouts: num(at(r.cells, col("SO"))),
        minutes: num(String(at(r.cells, col("MIP"))).split(":")[0]),
      }));
    }
  }
  return out;
}

/** Firestore doc id of a row: stable across runs. */
function rowId(row) {
  const who = row.sourcePlayerId ? `${row.sourcePlayerId}` : `${slug(row.name)}_${slug(row.team)}`;
  return `${row.source}_${row.season}_${who}${row.position === "G" ? "_g" : ""}`;
}

module.exports = { parseChiSkaters, parseChiGoalies, parseOlympedia, parseSwehockeyTeams, seasonFromEndYear, rowId, olyMinutes };
