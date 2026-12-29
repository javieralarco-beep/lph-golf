// Handicap LPH de cada jugador, calculado como en index.html (derive y gameHcp): hace falta para cerrar partidos que nadie preparó en la app.
// deno-lint-ignore no-explicit-any
type Any = any;
export const xr = (x: number) => (x < 0 ? -1 : 1) * Math.floor(Math.abs(x) + 0.5 + 1e-9);
export const capOf = (fed: number) => xr(fed + 0.000001) + 2;
function gameHcp(hist: number[], fed: number): { C: number; D: number } {
  const vals = hist.map((v) => Math.min(v, capOf(fed))).sort((a, b) => a - b).slice(0, 5), C = vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : fed;
  return { C, D: C - fed <= 2 ? (C >= 0 ? xr(C) : xr(C + 0.1)) : (fed >= 0 ? xr(fed + 2) : xr(fed + 2 + 0.1)) };
}
function strokesOn(h: number, si: number): number {
  if (!si) return 0;
  if (h >= 0) return Math.floor(h / 18) + (si <= h % 18 ? 1 : 0);
  return si > 18 - Math.min(18, -h) ? -1 : 0;
}
/** Puntos Stableford de un jugador en un partido: los metidos a mano o los de sus hoyos (0: bola levantada). */
export function points(g: Any, c: Any, p: string): number {
  if (Number.isFinite(g.stbFinal?.[p])) return g.stbFinal[p];
  if (!Array.isArray(c?.par) || !Array.isArray(c?.si)) return 0;
  let t = 0;
  for (let i = 0; i < 18; i++) { const v = g.scores?.[p]?.[i + 1]; if (v == null || c.par[i] == null || v === 0) continue; t += Math.max(0, c.par[i] + strokesOn(g.hcp?.[p], c.si[i]) - v + 2); }
  return t;
}
export type Hcp = { hist: number[]; histD: (string | null)[]; C: number; D: number };
/** Handicaps LPH con lo jugado antes de `until`. days: jugadores del grupo por día en campos que puntúan (computa con 4 o más); chg: quién cambió de handicap cada día, [antes, después]. */
export function hcpTable(players: Record<string, Any>, games: Record<string, Any>, courses: Record<string, Any>, until: string): { st: Record<string, Hcp>; days: Record<string, number>; chg: Record<string, Record<string, [number, number]>> } {
  const st: Record<string, Hcp> = Object.fromEntries(Object.entries(players).map(([id, p]) => [id, { hist: [...(p.seed || [])], histD: (p.seed || []).map(() => null), C: 0, D: 0 }]));
  const val = Object.values(games).filter((g) => g.status === "validated" && g.date < until && !g.xc && courses[g.courseId]?.ranking)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || 0) - (b.createdAt || 0) || (a.order || 0) - (b.order || 0));
  const days: Record<string, number> = {}, chg: Record<string, Record<string, [number, number]>> = {}; for (const g of val) for (const p of g.players) if (players[p]) days[g.date] = (days[g.date] || 0) + 1;
  const now = () => { for (const [id, s] of Object.entries(st)) Object.assign(s, gameHcp(s.hist, Number(players[id].fed))); }; now();
  for (const date of [...new Set(val.map((g) => g.date as string))]) {
    if (!(days[date] >= 4)) continue;
    const had = Object.entries(st).filter(([, s]) => s.hist.length).map(([id, s]) => [id, s.D] as const);
    for (const g of val.filter((x) => x.date === date)) for (const p of g.players) {
      const s = st[p]; if (!s || g.retired?.[p] || (g.validatedAt || Date.parse(date + "T23:59:59")) <= (players[p].seedAt || 0)) continue;
      s.hist = [Math.min(36 - points(g, courses[g.courseId], p) + g.hcp[p], capOf(Number(players[p].fed))), ...s.hist].slice(0, 10); s.histD = [date, ...s.histD].slice(0, 10);
    }
    now(); chg[date] = Object.fromEntries(had.filter(([id, d]) => st[id].D !== d).map(([id, d]) => [id, [d, st[id].D]]));
  }
  return { st, days, chg };
}
export const lphHcps = (players: Record<string, Any>, games: Record<string, Any>, courses: Record<string, Any>, until: string): Record<string, number> => Object.fromEntries(Object.entries(hcpTable(players, games, courses, until).st).map(([id, s]) => [id, s.D]));
/** Días que computan con todos sus partidos cerrados → huella de sus resultados, para no mandar dos veces lo mismo. Los partidos de campos que no puntúan no cuentan; los que aún no tienen campo, sí. */
export function closedDays(players: Record<string, Any>, games: Record<string, Any>, courses: Record<string, Any>, from: string, to: string): Record<string, string> {
  const by: Record<string, [string, Any][]> = {};
  for (const [id, g] of Object.entries(games)) if (g.date >= from && g.date <= to && !g.xc && (!g.courseId || courses[g.courseId]?.ranking)) (by[g.date] ??= []).push([id, g]);
  return Object.fromEntries(Object.entries(by).filter(([, gs]) => gs.every(([, g]) => g.status === "validated") && gs.reduce((n, [, g]) => n + g.players.filter((p: string) => players[p]).length, 0) >= 4)
    .map(([d, gs]) => [d, gs.sort((a, b) => a[0].localeCompare(b[0])).map(([id, g]) => id + ":" + g.players.map((p: string) => `${p}=${g.retired?.[p] ? "r" : points(g, courses[g.courseId], p)}/${g.hcp?.[p]}`).join()).join("|")]));
}
