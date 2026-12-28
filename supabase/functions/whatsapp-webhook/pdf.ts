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
function bytes(pages: string[]): Uint8Array<ArrayBuffer> {                                       // PDF mínimo: texto Helvetica y líneas, sin librerías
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
