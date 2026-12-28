// Handicap LPH de cada jugador, calculado como en index.html (derive y gameHcp): hace falta para cerrar partidos que nadie preparó en la app.
// deno-lint-ignore no-explicit-any
type Any = any;
export const xr = (x: number) => (x < 0 ? -1 : 1) * Math.floor(Math.abs(x) + 0.5 + 1e-9);
const capOf = (fed: number) => xr(fed + 0.000001) + 2;
function gameHcp(hist: number[], fed: number): number {
  const vals = hist.map((v) => Math.min(v, capOf(fed))).sort((a, b) => a - b).slice(0, 5), C = vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : fed;
  return C - fed <= 2 ? (C >= 0 ? xr(C) : xr(C + 0.1)) : (fed >= 0 ? xr(fed + 2) : xr(fed + 2 + 0.1));
}
function strokesOn(h: number, si: number): number {
  if (!si) return 0;
  if (h >= 0) return Math.floor(h / 18) + (si <= h % 18 ? 1 : 0);
  return si > 18 - Math.min(18, -h) ? -1 : 0;
}
/** Puntos Stableford de un jugador en un partido: los metidos a mano o los de sus hoyos (0: bola levantada). */
function points(g: Any, c: Any, p: string): number {
  if (Number.isFinite(g.stbFinal?.[p])) return g.stbFinal[p];
  if (!Array.isArray(c?.par) || !Array.isArray(c?.si)) return 0;
  let t = 0;
  for (let i = 0; i < 18; i++) { const v = g.scores?.[p]?.[i + 1]; if (v == null || c.par[i] == null || v === 0) continue; t += Math.max(0, c.par[i] + strokesOn(g.hcp?.[p], c.si[i]) - v + 2); }
  return t;
}
/** Handicap LPH con lo jugado antes de `until`. */
export function lphHcps(players: Record<string, Any>, games: Record<string, Any>, courses: Record<string, Any>, until: string): Record<string, number> {
  const hist: Record<string, number[]> = Object.fromEntries(Object.entries(players).map(([id, p]) => [id, [...(p.seed || [])]]));
  const val = Object.values(games).filter((g) => g.status === "validated" && g.date < until && !g.xc && courses[g.courseId]?.ranking)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || 0) - (b.createdAt || 0) || (a.order || 0) - (b.order || 0));
  const n: Record<string, number> = {}; for (const g of val) for (const p of g.players) if (players[p]) n[g.date] = (n[g.date] || 0) + 1;
  for (const g of val) for (const p of g.players) {
    if (!hist[p] || g.retired?.[p] || n[g.date] < 4) continue;                       // un día computa si juegan 4 o más del grupo
    if ((g.validatedAt || Date.parse(g.date + "T23:59:59")) <= (players[p].seedAt || 0)) continue;
    hist[p] = [Math.min(36 - points(g, courses[g.courseId], p) + g.hcp[p], capOf(players[p].fed)), ...hist[p]].slice(0, 10);
  }
  return Object.fromEntries(Object.entries(hist).map(([id, h]) => [id, gameHcp(h, players[id].fed)]));
}
