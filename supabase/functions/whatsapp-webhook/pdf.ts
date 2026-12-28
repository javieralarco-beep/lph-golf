import { capOf, type Hcp } from "./hcp.ts";
// PDF de los partidos de un día: el mismo que gamesPdf en index.html, para mandarlo al grupo.
export type Match = { teeTime: string | null; players: string[] };
const ORD = ["Primer", "Segundo", "Tercer", "Cuarto", "Quinto", "Sexto", "Séptimo", "Octavo", "Noveno", "Décimo"];
const W = 595, H = 842, M = 36;
const enc = (t: string) => t.normalize("NFC").replace(/\u2212/g, "-").replace(/[^\x20-\xff]/g, "?").replace(/[\\()]/g, (m) => "\\" + m);
const T = (x: number, y: number, t: string, o: { b?: number; s?: number; c?: string } = {}) => `${o.c || "0 0 0"} rg BT /${o.b === 0 ? "F1" : "F2"} ${o.s || 18} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${enc(t)}) Tj ET\n`;
const L = (y: number, g = "0.75") => `${g} G 0.6 w ${M} ${y} m ${W - M} ${y} l S\n`;

export function matchesPdf(day: string, course: string, ms: Match[]): Uint8Array<ArrayBuffer> {
  const pages: string[] = []; let ops = "", y = 0;
  const top = () => { if (ops) pages.push(ops); y = H - M - 10;
    ops = T(M, y, "LPH Golf · Partidos", { s: 26 }); y -= 28;
    ops += T(M, y, day + (course ? " · " + course : ""), { s: 16, b: 0, c: "0.25 0.25 0.25" }); y -= 14; ops += L(y, "0.3"); y -= 34; };
  top();
  ms.forEach((g, i) => { if (y - (34 + g.players.length * 28 + 18) < M) top();
    ops += T(M, y, (ORD[i] || (i + 1) + "º") + " partido", { s: 22 }) + (g.teeTime ? T(W - M - 150, y, "Salida " + g.teeTime, { s: 22, c: "0.1 0.45 0.2" }) : ""); y -= 32;
    for (const p of g.players) { ops += T(M + 18, y, p, { s: 20 }); y -= 28; }
    y -= 4; ops += L(y + 14); y -= 18; });
  pages.push(ops);
  return bytes(pages);
}
function bytes(pages: string[], W = 595, H = 842): Uint8Array<ArrayBuffer> {                                       // PDF mínimo: texto Helvetica y líneas, sin librerías
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"], kids: string[] = [];
  for (const ops of pages) { const n = objs.length; kids.push(n + 1 + " 0 R");
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${n + 2} 0 R >>`, `<< /Length ${ops.length} >>\nstream\n${ops}\nendstream`); }
  objs[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${kids.length} >>`;
  let out = "%PDF-1.4\n"; const offs: number[] = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length; out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
  return Uint8Array.from(out, (c) => c.charCodeAt(0) & 255);
}

/** Handicaps de todos: el mismo PDF que hcpPdf en index.html. */
// deno-lint-ignore no-explicit-any
export function hcpPdf(players: Record<string, any>, { st, chg: chgs }: { st: Record<string, Hcp>; chg: Record<string, Record<string, [number, number]>> }, rfegAt: string | null, today: string): Uint8Array<ArrayBuffer> {
  const W = 842, H = 595, M = 22, RH = 25, L = (x1: number, y1: number, x2: number, y2: number, g = "0.8") => g + " G 0.5 w " + x1 + " " + y1 + " m " + x2 + " " + y2 + " l S\n";
  const fmtDate = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }), addDays = (d: string, n: number) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
  const fmtH = (n: number) => typeof n === "number" && n < 0 ? "+" + Math.abs(n) : String(n), fmt1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 }), pname = (p: string) => players[p]?.name?.trim() || "Jugador";
  const ids = Object.keys(players).filter((p) => players[p].active !== false).sort((a, b) => st[a].C - st[b].C || pname(a).localeCompare(pname(b), "es"));
  const cols = [M, M+30, M+222, M+278, M+340], v0 = M+450, vw = (W - M - v0) / 10;
  const head = (y: number) => T(cols[0], y, "#", {s:14}) + T(cols[1], y, "Jugador", {s:14}) + T(cols[2], y, "RFEG", {s:14}) + T(cols[3], y, "Media 5", {s:14}) + T(cols[4], y, "LPH", {s:14}) +
    [...Array(10).keys()].map(k=>T(v0 + k*vw + 1, y, k === 0 ? "Últ." : String(k+1), {s:14})).join("") + L(M, y-5, W-M, y-5, "0.4");
  const fmtV = (v: number) => (Math.round(v * 10) / 10).toString().replace(".", ",");
  const pages: string[] = []; let ops = "", y = 0, page = 0;
  const newPage = () => { if (ops) pages.push(ops); page++; y = H - M;
    ops = T(M, y, "LPH Golf · Handicaps", {s:24}) + T(W - M - 220, y, fmtDate(today) + (page > 1 ? " · pág. " + page : ""), {s:15, b:0});
    y -= 22; ops += T(M, y, "Media de las 5 mejores de las 10 últimas vueltas que computan (tope: federación + 2).", {s:12, b:0, c:"0.35 0.35 0.35"});
    y -= 16; ops += T(M, y, "En rojo, las 5 que entran en la media (la más reciente a la izquierda). En verde, la federación que ha cambiado esta semana.", {s:12, b:0, c:"0.35 0.35 0.35"});
    y -= 16; ops += T(M, y, "LPH en verde si bajó en la última jornada que computa y en rojo si subió; en negrita los que cambiaron, con la diferencia entre paréntesis.", {s:12, b:0, c:"0.35 0.35 0.35"});
    if (lastDay) { y -= 16; ops += "0.05 0.3 0.75 RG 1.8 w " + M + " " + (y - 3).toFixed(1) + " 18 13 re S\n" + T(M + 24, y, "Con recuadro azul, el resultado del último día jugado (" + fmtDate(lastDay) + "). Si además está en rojo, entra en la media.", {s:12, b:0, c:"0.35 0.35 0.35"}); }
    ops += foot;                                                                     // al pie: fecha de la última actualización de la federación
    y -= 26; ops += head(y); y -= RH; };
  const rf = [rfegAt, ...Object.values(players).flatMap(x=>Object.keys(x.fedHist || {}))].filter(Boolean).sort().pop();   // la última revisión o el último cambio guardado, lo que sea más reciente
  const lastDay = ids.flatMap(p=>st[p].histD || []).filter(Boolean).sort().pop();   // último día con resultados que computan
  const foot = L(M, M + 28, W - M, M + 28, "0.4") + T(M, M, rf ? "Hándicap federación actualizado a fecha " + fmtDate(rf) : "Hándicap federación no actualizado", {s:24, b:1});
  const lastPool = Object.keys(chgs).sort().pop(), chg = lastPool ? chgs[lastPool] || {} : {};   // cambio de handicap LPH en la última pool
  newPage();
  ids.forEach((p, i) => { if (y < M + 46) newPage();
    const s = st[p], fd = Number(players[p].fed), cap = capOf(fd), hv = s.hist.map(v=>Math.min(v, cap));
    const used = new Set(hv.map((v,k)=>[v,k]).sort((a,b)=>a[0]-b[0] || a[1]-b[1]).slice(0,5).map(x=>x[1]));
    const fh = Object.keys(players[p].fedHist || {}).sort(), lastCh = fh.length > 1 ? fh[fh.length-1] : null, fedNew = lastCh && lastCh >= addDays(today, -7);   // en rojo si la federación ha cambiado en los últimos 7 días
    const cb = chg[p] ? 1 : 0, dd = chg[p] ? Math.round((chg[p][1] - chg[p][0]) * 10) / 10 : 0, cc = chg[p] ? (dd < 0 ? "0.1 0.55 0.2" : "0.85 0.1 0.1") : "0 0 0";   // cambiado en la última jornada: en negrita y con la diferencia
    if (i % 2) ops += "0.9 g " + M + " " + (y - 5).toFixed(1) + " " + (W - 2*M) + " " + RH + " re f\n";   // filas alternas en gris claro
    ops += T(cols[0], y, String(i + 1), {b:cb}) + T(cols[1], y, pname(p).slice(0, 18), {b:cb}) + T(cols[2], y, fmtH(players[p].fed), fedNew ? {c:"0.1 0.55 0.2", b:cb} : {b:cb}) + T(cols[3], y, fmt1(s.C), {b:cb}) + T(cols[4], y, fmtH(s.D), {s:27, b:1, c:cc});
    if (cb) ops += T(cols[4] + 15.2 * String(fmtH(s.D)).length + 2, y, "(" + (dd > 0 ? "+" : "-") + String(Math.abs(dd)).replace(".", ",") + ")", {s:18, b:1, c:cc});
    hv.forEach((v,k)=>{ const red = used.has(k);
      ops += T(v0 + k*vw + 1, y + 1, fmtV(v), {s:19, c: red ? "0.85 0.1 0.1" : "0 0 0"});
      if (lastDay && s.histD?.[k] === lastDay) ops += "0.05 0.3 0.75 RG 1.8 w " + (v0 + k*vw - 3).toFixed(1) + " " + (y - 2.5).toFixed(1) + " " + (vw - 2).toFixed(1) + " " + (RH - 5) + " re S\n";
    });
    ops += L(M, y - 5, W - M, y - 5); y -= RH; });
  { const ch = Object.entries(chg).filter(([id])=>players[id]).sort((a,b)=>pname(a[0]).localeCompare(pname(b[0]),"es"));   // nota: quién sube y quién baja
    type Ch = [string, [number, number]]; const it = (x: Ch) => pname(x[0]) + " " + fmtH(x[1][0]) + " > " + fmtH(x[1][1]);
    const dn = ch.filter(x=>x[1][1] < x[1][0]).map(it), up = ch.filter(x=>x[1][1] > x[1][0]).map(it);
    const wrap = (lab: string, arr: string[]) => { const out: string[] = []; let cur = lab; for (const t of arr){ const add = (cur === lab ? " " : " · ") + t; if ((cur + add).length > 60){ out.push(cur); cur = "      " + t; } else cur += add; } out.push(cur); return out; };
    const dfs = ids.map(p=>{ const f = Number(players[p].fed), d = Number(st[p].D); return Number.isFinite(f) && Number.isFinite(d) && players[p].fed !== "" && players[p].fed != null ? Math.round(f) - d : null; }).filter((v): v is number => v != null);   // federación redondeado − LPH
    const avgD = dfs.length ? Math.round(dfs.reduce((t,v)=>t+v, 0) / dfs.length * 10) / 10 : null;
    const avgLine = avgD == null ? null : "Media hcp federación redondeado - hcp LPH: " + (avgD > 0 ? "+" : "") + String(avgD).replace(".", ",") + " (" + dfs.length + " jugadores)";
    const lines = [lastPool ? "Cambios de handicap LPH en la jornada del " + fmtDate(lastPool) + ":" : "Sin jornadas que computen todavía.",
      ...(lastPool && !ch.length ? ["Nadie ha cambiado de handicap."] : []), ...(dn.length ? wrap("Bajan:", dn) : []), ...(up.length ? wrap("Suben:", up) : []), ...(avgLine ? [avgLine] : [])];
    if (y - 14 - lines.length * 28 < M + 40) newPage(); y -= 14;
    let cl = "0 0 0"; lines.forEach((t,k)=>{ cl = t.startsWith("Bajan") ? "0.1 0.55 0.2" : t.startsWith("Suben") ? "0.85 0.1 0.1" : t.startsWith(" ") ? cl : "0 0 0";
      ops += T(M, y, t, {s:24, b:1, c: cl}); y -= 28; }); }
  pages.push(ops);
  return bytes(pages, W, H);
}
