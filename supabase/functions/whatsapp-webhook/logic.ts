// Lógica pura del bot de WhatsApp (sin red ni base de datos): se prueba con logic.test.ts
export type Signup = { pid: string; date: string; courseId: string | null; booking: boolean; guest?: boolean };
/** who: nombre tal como lo escriben, o null si es quien escribe. */
export type Action = { type: "signup" | "drop"; who: string | null; date: string; courseId: string | null; shift: "m" | "t" | null; booking: boolean };
/** Horas de salida de un día y campo. date null: no dicen el día. exact: con sus minutos, así que delatan el campo. */
export type Tee = { date: string | null; courseId: string | null; times: string[]; exact?: boolean };
/** Comentario para un día. who: de quién es (como lo escriben), o null si es de quien escribe. */
export type Note = { date: string; who: string | null; text: string };
export type List = { actions: Action[]; tees: Tee[]; notes: Note[] };
export type Decision = { kind: "act"; actions: Action[]; tees?: Tee[]; notes?: Note[]; list?: boolean } | { kind: "ask"; why: string } | { kind: "ignore" } | { kind: "claude" };
export type Ctx = { me: string | null; today: string; signups: Signup[]; recentDays: string[] };   // recentDays: días de los que se ha hablado hace poco

export const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9+/ ]+/g, " ").replace(/\s+/g, " ").trim();
export const addDays = (d: string, n: number) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const madrid = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" });
export const madridDay = (ms: number) => madrid.format(new Date(ms));

const WD = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
const WD_ES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MON = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const isOther = (id: string | null) => id === "valderrama" || id === "sotogrande";   // estos partidos van por otro lado: ni se apunta desde el chat ni sale en el listado
const COURSES: [RegExp, string][] = [
  [/\b(?:(?:en|a) )?(?:puerta de hierro |ph )?(?:arriba|ph arriba)\b/, "ph-arriba"], [/\b(?:(?:en|a) )?(?:puerta de hierro |ph )?(?:abajo|ph abajo)\b/, "ph-abajo"],
  [/\b(?:(?:en|a) )?(?:la )?moraleja ([1-4])\b/, "moraleja-"], [/\b(?:(?:en|a) )?valderrama\b/, "valderrama"], [/\b(?:(?:en|a) )?sotogrande\b/, "sotogrande"],
];

/** Días nombrados en un texto (ya normalizado) y el texto sin ellos. `today` es el día en que se escribió. */
export function takeDays(t: string, today: string): { days: string[]; rest: string } {
  const days: string[] = [], add = (d: string) => { if (!days.includes(d)) days.push(d); return " "; };
  const dow = new Date(today + "T12:00:00Z").getUTCDay(), [ty] = today.split("-").map(Number);
  const make = (dd: number, mm: number) => { let d = `${ty}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
    if (d < today) d = String(ty + 1) + d.slice(4);
    return Number.isNaN(Date.parse(d + "T12:00:00Z")) || addDays(d, 0) !== d ? null : d; };
  const pre = "(?:(?:para|el|este|del|de|dia) )*";
  let r = t.replace(new RegExp(`\\b${pre}(?:(?:${WD.join("|")}) )?(\\d{1,2})(?: de (${MON.join("|")})|/(\\d{1,2}))(?!\\d)`, "g"), (m, dd, mon, mm) => { const d = make(+dd, mon ? MON.indexOf(mon) + 1 : +mm); return d ? add(d) : m; });
  r = r.replace(new RegExp(`\\b${pre}(${WD.join("|")})(?: (?:dia )?(\\d{1,2}))?\\b`, "g"), (m, w, dd) => {
    const near = addDays(today, (WD.indexOf(w) - dow + 7) % 7);
    if (!dd) return add(near);
    for (let k = 0; k < 6; k++) { const d = addDays(near, 7 * k); if (+d.slice(8) === +dd) return add(d); }   // «sábado 9»
    return m; });
  r = r.replace(/\b(?:(?:para|el|este|del|de) )*dia (\d{1,2})\b(?![:.h/])/g, (m, dd) => { for (let k = 0; k < 31; k++) if (+addDays(today, k).slice(8) === +dd) return add(addDays(today, k)); return m; });   // «el día 6»: el próximo
  r = r.replace(/\b(?:para )?pasado manana\b/g, () => add(addDays(today, 2)));
  r = r.replace(/\b(?:(?:para|el|lo|de) )*(?<!la |por )manana\b/g, () => add(addDays(today, 1))).replace(/\b(?:para )?hoy\b/g, () => add(today));
  return { days, rest: r.replace(/\s+/g, " ").trim() };
}

/** Horas de salida (12:25, 12.25, 12h25, «a las 10») y el texto sin ellas. Solo horas de jugar al golf: de 7 a 20. */
export function takeTimes(raw: string): { times: string[]; rest: string } {
  const times: string[] = [], add = (m: string, h: number, mm: string) => { if (h < 7 && !/[:.h]/.test(m)) h += 12; if (h < 7 || h > 20) return m; const v = String(h).padStart(2, "0") + ":" + mm; if (!times.includes(v)) times.push(v); return " "; };
  const pre = "(?:(?:hora de )?salida:? )?(?:hora:? )?(?:a las? |las )?";
  const rest = raw.replace(new RegExp(`(?<![\\d/.:])${pre}(\\d{1,2})[:.h]([0-5]\\d)(?![\\d/.:])(?: ?h(?:oras)?\\b\\.?)?`, "gi"), (m, h, mm) => add(m, +h, mm))
    .replace(/(?<![\d/.:])(?:salida )?a las (\d{1,2})(?![\d/.:])(?: ?h(?:oras)?\b\.?)?/gi, (m, h) => add(m, +h, "00"));
  return { times: times.sort(), rest };
}

/** «13 05 y 13 15» → 13:05 y 13:15; «13 10 20 y 30» → 13:10, 13:20 y 13:30. null si no son horas. forced: números escritos con su «:» detrás. */
function runTimes(n: number[], forced: boolean[]): string[] | null {
  const out: string[] = []; let h = -1, last = -1;
  const hour = (i: number) => n[i] >= 7 && n[i] <= 20 && i + 1 < n.length && !forced[i + 1] && n[i + 1] < 60 && n[i + 1] % 5 === 0;
  for (let i = 0; i < n.length; i++) {
    const min = h >= 0 && !forced[i] && n[i] < 60 && n[i] % 5 === 0 && n[i] > last, spaced = min && n[i] - last === 10 && n[i + 1] - n[i] === 10;
    if (hour(i) && (!min || (n[i] === h && !spaced))) { h = n[i]; last = n[++i]; }
    else if (min) last = n[i]; else return null;
    out.push(String(h).padStart(2, "0") + ":" + String(last).padStart(2, "0"));
  }
  return out.length ? out : null;
}
/** Como takeTimes, y además las horas como se escriben en el chat, sin «:». Solo para cabeceras, líneas sueltas y frases, no junto a un nombre. */
export function readTimes(raw: string): { times: string[]; rest: string; exact: boolean } {
  const dates: string[] = [], times: string[] = [];
  let s = raw.replace(/§/g, " ").replace(/([:.h]\d\d)\/(?=\d{1,2}[:.h]\d\d)/gi, "$1 ").replace(new RegExp(`\\b\\d{1,2}(?:/\\d{1,2}(?!\\d)| de (?:${MON.join("|")}))`, "gi"), (m) => `§${dates.push(m) - 1}§`);
  s = s.replace(/(?<![\d§/.:])(?:a las |las )?\d{1,4}(?:(?:\s*[:.h,;–-]\s*|\s+)(?:y\s+)?(?:a las |las )?\d{1,4})*(?![\d§/])(?:\s?h(?:oras)?\b\.?)?/gi, (m) => {
    const n: number[] = [], f: boolean[] = [], at: number[] = [];
    for (const x of m.matchAll(/(\d+)([:.h](?=\d))?/gi)) { if (x[1].length > 2) { n.push(+x[1].slice(0, -2), +x[1].slice(-2)); f.push(true, false); at.push(x.index, x.index); } else { n.push(+x[1]); f.push(!!x[2]); at.push(x.index); } }
    for (let k = 0; k < 2 && k < n.length; k++) { const t = runTimes(n.slice(k), f.slice(k)); if (t) { times.push(...t); return (k ? m.slice(0, at[k]) : "") + " "; } }   // el primer número puede ser el del día: «jueves 31 13 05»
    return m; });
  s = s.replace(/§(\d+)§/g, (_m, k) => dates[+k]);
  const exact = times.length > 0, t = takeTimes(s);
  return { times: [...new Set([...times, ...t.times])].sort(), rest: t.rest, exact: exact && !t.times.length };
}
/** Puerta de Hierro: las salidas acabadas en 5 son del campo de abajo y las acabadas en 0, del de arriba. Mezcladas, no se sabe. */
export function courseOfTimes(times: string[]): string | null {
  const e = [...new Set(times.map((t) => t.slice(-1)))]; return e.length !== 1 ? null : e[0] === "5" ? "ph-abajo" : "ph-arriba"; }
/** Contestación a «¿sorteo los partidos?». null: no contesta a eso. */
export function yesNo(raw: string): "yes" | "no" | null {
  const t = norm(raw);
  if (/^(?:si+|vale|ok|okey|dale|venga|claro|perfecto|adelante|por favor|porfa|sortea\w*|que sortee|hazlo)(?: (?:si+|vale|ok|por favor|porfa|gracias|claro|dale|venga|sortea\w*|que sortee|sorteo|la app|los partidos|adelante|hazlo|perfecto))*$/.test(t)) return "yes";
  return /^no+(?: (?:gracias|hace falta|sortees|todavia|aun|por ahora))*$/.test(t) ? "no" : null;
}
/** Partidos de 3 y 4 que salen con n jugadores (como split_sizes en la base de datos; con 5 juegan 4). */
export const matchCount = (n: number) => { if (n === 5) n = 4; if (n < 3) return 0; for (let k = Math.floor(n / 4); k >= 0; k--) if ((n - 4 * k) % 3 === 0) return k + (n - 4 * k) / 3; return 0; };

const NO = /\b(no|ni|nadie|si no|depende|quizas?|igual|creo|duda|a lo mejor|puede que|invitad[oa]s?|con|quien|cuantos|alguien|\?)\b/;
const DROP = /\b(me borro|borradme|borrame|me doy de baja|dadme de baja|dame de baja|me quito|quitadme|quitame|me desapunto|desapuntadme|desapuntame|me caigo|me bajo)\b/;
const STRONG = /\b((?:yo )?me apunto|apuntadme|apuntame|contad conmigo|cuenta conmigo|contar conmigo)\b/;
const WEAK = /(^| )(yo voy|voy|yo juego|juego|yo|\+ ?1|me sumo|presente)(?= |$)/;
const BOOK = /\b(?:y )?(?:yo )?(?:cojo|voy a coger|pongo|he cogido|he puesto|ya tengo) (?:la )?hora\b/;
const FILL = /\b(yo|tambien|gracias|por favor|porfa|al|a|el|en|para|y|ok|vale|hola|buenas|buenos dias|buenas tardes|chicos|señores|partido|golf|lista|la|del|de|si|ahi|abrazos?|un|saludos)\b/g;
const NOTNAME = /\b(hora|coger|poner|pedir|lleg\w*|tarde|solo|pued[eo]\w*|si|antes|despues|pero|por|sobre|campo|falta\w*|libres?|plazas?|nadie|quien|jugamos|jugar|partidos?|gracias|salidas?|listas?|listado|apunta\w*|hola|buen[oa]s|cen\w*|comida|comer|copas?|clase|torneo|viaje|app|lluvia|llueve|creo|igual|duda|seguro|no|yo|la|el|los|las|un|una|que|con|para|hoy|manana|todos|ok|vale|perfecto|genial)\b/;
const words = (s: string) => s.match(/[\p{L}\p{M}´'’]+/gu) ?? [];

/** Una línea de un listado → nombre limpio, o null si no parece un nombre. */
export function cleanName(line: string): string | null {
  if (line.includes("?")) return null;
  const s = line.replace(/\([^)]*\)/g, " ").replace(/^\s*\d{1,2}\s*[.)ºª-]*\s*/, "").replace(/[^\p{L}\p{M}´'’\-\d:. ]+/gu, " ").replace(/^[-. ]+|[-. ]+$/g, "").replace(/\s+/g, " ").trim();
  if (/[\d:]/.test(s) || s.length < 2 || s.length > 40 || words(s).length > 5 || NOTNAME.test(norm(s))) return null;
  return s;
}
const splitNames = (s: string) => s.split(/,|\/|\+|;| y | e (?=[iI])/).map((x) => x.trim()).filter(Boolean);
/** Quita los campos de un texto normalizado. */
function takeCourse(s: string): { courseId: string | null; n: number; rest: string } {
  let courseId: string | null = null, n = 0;
  for (const [re, id] of COURSES) s = s.replace(re, (_m, k) => { n++; courseId = id === "moraleja-" ? id + k : id; return " "; });
  return { courseId, n, rest: s.replace(/\s+/g, " ").trim() };
}
function header(line: string, today: string) {
  const t = norm(line), d = takeDays(t, today); if (d.days.length !== 1) return null;
  const c = takeCourse(d.rest);
  return c.n <= 1 && !c.rest.replace(FILL, " ").trim() ? { date: d.days[0], courseId: c.courseId, bare: !/\d|hoy|manana/.test(t) } : null;
}
/** Delante de cada comentario en el listado que manda el bot. */
const MARK = "💬";
type Item = { who: string; booking: boolean; shift: "m" | "t" | null; note: string | null };
/** «Javier (hora)», «Diego (llega tarde)», «Vega - solo por la mañana»: el nombre y lo que lleva al lado. */
function takeItem(raw: string, times: string[]): Item | null {
  const extra: string[] = [], dash = /^(.*\p{L}.*?)\s+[-–]\s+(.+)$/u.exec(raw.replace(/\(([^)]*)\)/g, (_m, x) => { extra.push(x); return " "; }));
  let s = dash ? dash[1] : raw.replace(/\([^)]*\)/g, " "); if (dash) extra.push(dash[2]);
  let booking = false, shift: "m" | "t" | null = null; const notes: string[] = [];
  const HORA = /(?:\b(?:coge|pone|cojo|pongo|con) (?:la )?)?\bhora\b:?/gi, falta = /\b(falta|sin|no|quien|coger|poner|pedir)\b/.test(norm(s));
  if (!falta && /\bhora\b/i.test(s)) { const t = takeTimes(s); times.push(...t.times); booking = !t.times.length || HORA.test(t.rest); s = t.rest.replace(HORA, " "); }
  else { const t = takeTimes(s); if (t.times.length && cleanName(t.rest)) { times.push(...t.times); s = t.rest; } }
  for (const x of extra) {
    const t = takeTimes(x), n = norm(t.rest.replace(HORA, " ")), sh = /^(?:solo )?(?:por )?(?:la |de )?(manana|tarde)$/.exec(n);
    if (sh) shift = sh[1] === "tarde" ? "t" : "m";
    else if (!n) { times.push(...t.times); if (/\bhora\b/i.test(t.times.length ? t.rest : x)) booking = true; }
    else if (!/^(?:inv\w*|\d+|hcp \d+)$/.test(n)) notes.push(x.trim());
  }
  const who = cleanName(s); return who ? { who, booking, shift, note: notes.join(". ") || null } : null;
}
/** Listado del grupo: un día y debajo los nombres. null si el mensaje no tiene esa forma. */
export function readList(raw: string, today: string): List | null {
  const blocks: { date: string; courseId: string | null; bare: boolean; names: string[]; times: string[]; exact: boolean }[] = [], paren: string[] = [];
  const put = (s: string) => s.replace(/§(\d+)§/g, (_m, k) => paren[+k]);              // los paréntesis van aparte para no partirlos por sus comas
  raw = raw.replace(/§/g, " ");
  for (const line of raw.split("\n")) {
    if (!line.trim() || line.trim().startsWith(MARK)) continue;                    // comentarios del listado del bot, copiados
    const t = readTimes(line), whole = header(t.rest, today), colon = line.search(/:(?!\d)/), pre = !whole && colon > 0 ? readTimes(line.slice(0, colon)) : null, h = whole ?? (pre ? header(pre.rest, today) : null);
    const split = (x: string) => splitNames(x.replace(/\([^)]*\)/g, (m) => ` §${paren.push(m) - 1}§ `));
    if (h) { blocks.push({ ...h, names: whole ? [] : split(line.slice(colon + 1)), times: whole ? t.times : pre!.times, exact: whole ? t.exact : pre!.exact }); continue; }
    if (!blocks.length) continue;
    const b = blocks[blocks.length - 1];
    if (t.times.length && !norm(t.rest).replace(/\b(hora|salida)\b/g, " ").replace(FILL, " ").trim()) { b.times.push(...t.times); b.exact = t.exact; } else b.names.push(...split(line));
  }
  if (!blocks.some((b) => b.names.length)) return null;
  // «Sábado … Domingo …» copiado un domingo: ese sábado ya pasó, no es el de la semana que viene
  const out: List = { actions: [], tees: [], notes: [] };
  for (const b of blocks.filter((b, i) => !isOther(b.courseId) && !(b.bare && blocks.slice(i + 1).some((x) => x.bare && x.date < b.date)))) {
    for (const n of b.names) { const it = takeItem(put(n), b.times); if (!it) continue;
      out.actions.push({ type: "signup", who: it.who, date: b.date, courseId: b.courseId, shift: it.shift, booking: it.booking });
      if (it.note) out.notes.push({ date: b.date, who: it.who, text: it.note }); }
    if (b.times.length) out.tees.push({ date: b.date, courseId: b.courseId, times: [...new Set(b.times)].sort(), ...(b.exact ? { exact: true } : {}) });
  }
  return out;
}
export const parseList = (raw: string, today: string): Action[] | null => readList(raw, today)?.actions ?? null;

/** Resultados Stableford de un partido: «Borja e 36 / Diego 32 / Vega 31», cada uno en su línea o seguidos. date null: no dicen el día. */
export type Results = { date: string | null; rows: { who: string; pts: number }[] };
const ROW = /(\p{L}[\p{L}\p{M}´'’.\- ]*?)\s*[:=–-]*\s*(?<!\d)(\d{1,2})(?![\d:/])(?:\s*(?:puntos?|pts?|p|stableford|stb)(?!\p{L})\.?)?/giu;
export function readResults(raw: string, today: string): Results | null {
  if (raw.length > 700 || raw.includes("?")) return null;
  let date: string | null = null; const rows: Results["rows"] = [];
  for (const line of raw.split("\n")) {
    const t = norm(line).replace(/\b(?:resultados?|stableford|puntos|partido|tarjetas?)\b/g, " "), past = /\bayer\b/.test(t) ? addDays(today, -1) : null, h = past ? null : header(t, today);
    if (past || h) { date = past ?? (h!.bare && h!.date > today ? addDays(h!.date, -7) : h!.date); continue; }      // «domingo» escrito el lunes es el de ayer
    const got: Results["rows"] = []; let bad = false;
    const rest = line.replace(/\([^)]*\)/g, " ").replace(/^\s*\d{1,2}\s*[.)ºª-]+\s*/, "").replace(ROW, (_m, n, v) => { const who = cleanName(n.replace(/^y\s+/i, "")); if (who && !WD.includes(norm(who).split(" ")[0])) got.push({ who, pts: +v }); else bad = true; return " "; });
    if (!bad && !/[\p{L}\d€$%+]/u.test(rest.replace(/\by\b/gi, " "))) rows.push(...got);
  }
  // un listado de handicaps tiene la misma forma, pero con números bajos
  if (!rows.length || (date && date > today) || rows.some((r) => r.pts < 5 || r.pts > 60) || rows.reduce((s, r) => s + r.pts, 0) / rows.length < 20) return null;
  return { date, rows };
}

/** «envíalo a la app», «manda el listado»… en una línea suelta: pasar lo del chat a la app y mandar el listado ya. */
const CMD = /^(?:por favor )?(?:envia\w*|manda\w*|pasa\w*|sube\w*|subid\w*|actualiza\w*)(?: (?:el listado|la lista|todo))?(?: (?:a la app|al chat|al grupo))?(?: (?:por favor|porfa|gracias))?$/;
export const isCommand = (line: string) => { const t = norm(line); return CMD.test(t) && /\b(app|listado|lista)\b/.test(t); };

export type Person = { id: string; name: string; short?: string };
const lev = (a: string, b: string) => { let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(q[j - 1] + 1, p[j] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; } return p[b.length]; };
const LINK = /^(de|del|la|los|las|dl|y)$/;
/** Personas que encajan con un nombre escrito a mano: «Borja E», «Vega», «dornelas»… */
export function findPeople(who: string, people: Person[]): string[] {
  const q = norm(who), exact = people.filter((p) => norm(p.short || "") === q || norm(p.name) === q);
  if (exact.length) return exact.map((p) => p.id);
  const qs = q.split(" ").filter((w) => !LINK.test(w)); if (!qs.length) return [];
  return people.filter((p) => {
    const ws = norm(p.name).split(" "), pool = [...ws, ...ws.slice(1).map((w, i) => ws[i] + w), ...norm(p.short || "").split(" ").filter((w) => w.length > 2)].filter((w) => w && !LINK.test(w));
    return qs.every((x, i) => { const k = pool.findIndex((w) => (w.startsWith(x) && (x.length >= 3 || (i > 0 && x.length >= 1))) || (x.length >= 6 && lev(x, w) <= (x.length >= 9 ? 2 : 1)));
      if (k < 0) return false; pool.splice(k, 1); return true; });
  }).map((p) => p.id);
}
/** ¿El nombre escrito son trozos del nombre real («Borja E»), sin erratas? Entonces sirve para llamarle así en el listado. */
export const isNick = (who: string, p: Person) => { const ws = [...norm(p.name).split(" "), ...norm(p.short || "").split(" ")]; return norm(who).split(" ").every((x) => ws.some((w) => w.startsWith(x))); };
/** Cómo distinguir a los que se llaman igual: «Borja E», «Borja R»; si coincide la inicial, nombre completo. */
export function labels(people: Person[]): string[] {
  const l = people.map((p) => { const [first, ...rest] = p.name.trim().split(/\s+/), sur = rest.find((w) => !LINK.test(norm(w))); return sur ? `${first} ${sur[0].toUpperCase()}` : p.name; });
  return l.map((x, i) => l.filter((y) => norm(y) === norm(x)).length > 1 ? people[i].name : x);
}
/** Respuesta a «¿qué Borja?»: «E», «Borja E», «el de la Rosa»… Devuelve el id si solo encaja uno. */
export function pickAnswer(text: string, name: string, options: Person[]): string | null {
  const t = norm(text).replace(/^(?:(?:es|soy|era|el|la|me refiero a|a) )+/, ""); if (!t || t.split(" ").length > 4) return null;
  for (const q of [t, norm(name) + " " + t]) { const f = findPeople(q, options); if (f.length === 1) return f[0]; }
  return null;
}
export const dayName = (date: string, today: string) => { const d = new Date(date + "T12:00:00Z"), wd = WD_ES[d.getUTCDay()]; return date > addDays(today, 6) ? `${wd} ${d.getUTCDate()} de ${MON[d.getUTCMonth()]}` : wd; };
export const join = (a: string[], last: string) => a.length > 1 ? a.slice(0, -1).join(", ") + ` ${last} ` + a[a.length - 1] : a[0] ?? "";
export const question = (name: string, dates: string[], options: string[], today: string) => `¿Qué ${name} se apunta ${join([...dates].sort().map((d) => "el " + dayName(d, today)), "y")}? ¿${join(options, "o")}?`;

/** «pepe garcia» → «Pepe Garcia», respetando mayúsculas ya puestas. */
export const niceName = (s: string) => s.split(" ").map((w) => LINK.test(w.toLowerCase()) ? w : w.charAt(0).toLocaleUpperCase("es") + w.slice(1)).join(" ");

const OTHERS = /^(?:tambien )?(?:se apuntan?|apuntad? a|apuntar a|apunto a|apuntadme a|apuntame a) (.+)$/, OTHERS2 = /^(.+?) (?:tambien )?se apuntan?(?: tambien)?$/;
function parseOthers(raw: string, s: string): string[] | null {                // s: texto normalizado, ya sin día, campo ni turno
  const m = OTHERS.exec(s) ?? OTHERS2.exec(s); if (!m) return null;
  const orig = new Map(words(raw).map((w) => [norm(w), w]));                      // recupera tildes y mayúsculas
  const names = m[1].replace(/\b(por favor|gracias|tambien|porfa)\b/g, " ").split(/ y (?:a )?| a /).map((n) => n.trim().replace(/^a /, "")).filter(Boolean)
    .map((n) => cleanName(n.split(" ").map((w) => orig.get(w) ?? w).join(" ")));
  return names.length && names.every(Boolean) ? names as string[] : null;
}
/** Filtro previo: solo estos mensajes pueden llegar a Claude. */
const MAYBE = /\b(apunt\w*|borr\w*|desapunt\w*|baja|quit\w*|juego|jugar|juega\w*|jugamos|voy|vamos|vais|cont\w* conmigo|me sumo|sumo|me caigo|me bajo|no puedo|no voy|no llego|me uno|dentro|fuera|presente|plaza|hueco|coger hora|cojo hora|partido)\b|\+ ?\d/;

const TEEWORDS = /\b(tenemos|tengo|hay|cogid[ao]|reservad[ao]|he cogido|hemos cogido|cogi|salimos|salida|hora|jugamos|confirmad[ao]|puesta|puesto|nos han dado|horas|salidas|horarios?|reservas|partidos|puerta de hierro|ph|campo|son|dos|tres|hora de)\b/g;
/** Una frase: las reglas de parseSay, más la hora de salida y el comentario que lleve detrás («me apunto el sábado, pero llego justo»). */
export function parseRules(raw: string, c: Ctx): Decision {
  const d = parseSay(raw, c); if (d.kind === "act" || (d.kind === "ask") || raw.length > 300 || raw.includes("?")) return d;
  const tt = readTimes(raw), k = takeDays(norm(tt.rest), c.today), cs = takeCourse(k.rest);
  if (tt.times.length && k.days.length <= 1 && cs.n <= 1 && !isOther(cs.courseId)) {
    const tee = { date: k.days[0] ?? null, courseId: cs.courseId, times: tt.times, ...(tt.exact ? { exact: true } : {}) };
    if (!cs.rest.replace(TEEWORDS, " ").replace(FILL, " ").trim()) return tee.date || tt.exact ? { kind: "act", actions: [], tees: [tee] } : d;
    if (!tee.date) return d;
    const x = parseSay(tt.rest, c); if (x.kind === "act" && !x.list && x.actions.every((a) => a.type === "signup")) return { ...x, tees: [tee] };
  }
  const cut = /^(.+?)(?:\s*[,.;(\n]\s*|\s+(?=(?:pero|aunque|solo|sólo)\b))(.+)$/isu.exec(raw.trim());
  if (cut && norm(cut[2]) && !/\b(si|depende|quizas?|igual|creo|duda|a lo mejor|puede que|no me apunto|no voy|no puedo|invitad[oa]s?|cena|comida|valderrama|sotogrande)\b/.test(norm(cut[2])) && !takeDays(norm(cut[2]), c.today).days.length) {
    const x = parseSay(cut[1], c); if (x.kind === "act" && !x.list) return { ...x, notes: [...new Set(x.actions.map((a) => a.date))].map((date) => ({ date, who: null, text: raw.trim() })) }; }
  return d;
}
const GOLF = /\b(llego|llegamos|jugar|juego|voy a comer|de reserva|hueco|buggy|me retras\w*)\b/;
/** Días a los que se refiere un comentario del chat: los que nombra o, si habla de su asistencia sin decir el día, el único que hay abierto. [] si es charla. */
export function commentDays(raw: string, today: string, open: string[], recentDays: string[]): string[] {
  const t = norm(raw), golf = GOLF.test(t);
  if (raw.length > 300 || raw.includes("?") || /https?:/i.test(raw) || /^(?:borra|quita|elimina)\w*\b/.test(t) || t.split(" ").length < 3 || /\b(valderrama|sotogrande)\b/.test(t) || raw.split("\n").some(isCommand)) return [];
  const days = takeDays(t.replace(/\bpor la manana\b/g, " "), today).days;
  if (days.length) return days.length > 3 ? [] : days.filter((d) => open.includes(d));
  return golf && open.length === 1 && recentDays.every((d) => d === open[0]) ? open : [];
}

function parseSay(raw: string, c: Ctx): Decision {
  const t = norm(raw);
  if (!t || raw.length > 4000) return { kind: "ignore" };
  const list = readList(raw, c.today);
  if (list) return list.actions.length || list.tees.length ? { kind: "act", ...list, list: true } : { kind: "ignore" };
  if (raw.length > 700) return { kind: "ignore" };
  const maybe: Decision = MAYBE.test(t) ? { kind: "claude" } : { kind: "ignore" };
  if (raw.includes("?") || NO.test(t)) return maybe;
  let shift: "m" | "t" | null = null;
  let s = t.replace(/\b(?:por la (manana|tarde)|de (tarde))\b/g, (_m, x, y) => { shift = (x || y) === "tarde" ? "t" : "m"; return " "; }).replace(/\s+/g, " ").trim();
  const dd = takeDays(s, c.today); s = dd.rest;
  const tc = takeCourse(s), courseId = tc.courseId, nCourses = tc.n; s = tc.rest;
  if (isOther(courseId)) return { kind: "ignore" };
  const booking = BOOK.test(s); s = s.replace(BOOK, " ");
  if (booking && c.me && dd.days.length && nCourses <= 1 && !s.replace(FILL, " ").trim() && dd.days.every((x) => c.signups.some((y) => y.pid === c.me && y.date === x)))   // «cojo hora el jueves», ya apuntado
    return { kind: "act", actions: dd.days.map((date) => ({ type: "signup" as const, who: null, date, courseId, shift, booking })) };
  const open = [...new Set(c.signups.filter((x) => x.date >= c.today).map((x) => x.date))];
  const only = open.length === 1 && c.recentDays.every((d) => d === open[0]) ? open : [];           // sin decir el día: solo si no hay otro posible
  const others = STRONG.test(s) && !/^apuntad?me a /.test(s) ? null : parseOthers(raw, s);
  if (others && nCourses <= 1) { const days = dd.days.length ? dd.days : only;
    return days.length ? { kind: "act", actions: days.flatMap((date) => others.map((who) => ({ type: "signup" as const, who, date, courseId, shift, booking }))) } : { kind: "claude" }; }
  const drop = DROP.test(s), strong = STRONG.test(s), weak = !drop && !strong && WEAK.test(s);
  if (Number(drop) + Number(strong) + Number(weak) !== 1) return maybe;
  s = s.replace(drop ? DROP : strong ? STRONG : WEAK, " ").replace(FILL, " ").trim();
  if (s || nCourses > 1) return maybe;                                    // queda algo sin entender: que lo lea Claude
  if (!c.me) return dd.days.length || !weak ? { kind: "ask", why: "phone" } : { kind: "ignore" };
  let days = dd.days;
  if (!days.length) {
    const mine = [...new Set(c.signups.filter((x) => x.pid === c.me && x.date >= c.today).map((x) => x.date))];
    if (drop && mine.length === 1 && c.recentDays.every((d) => d === mine[0])) days = mine;
    else if (strong && only.length) days = only;
    else return { kind: "claude" };
  }
  return { kind: "act", actions: days.map((date) => ({ type: drop ? "drop" : "signup", who: null, date, courseId, shift, booking })) };
}

/** Quiere apuntar o borrar a alguien pero las reglas no saben qué hacer (sin Claude): queda anotado como duda. */
export function unclearIntent(raw: string): boolean {
  const t = norm(raw);
  return raw.length <= 200 && !raw.includes("?") && (STRONG.test(t) || DROP.test(t) || /\bse apuntan?\b/.test(t)) && !/\b(no|cen\w*|com(?:ida|er|emos)|copas?|padel|viaje|chat|grupo)\b/.test(t);
}

/** Comprueba lo que propone Claude: fechas y campos posibles, y bajas únicamente de quien escribe. */
export function checkActions(a: Action[], today: string, courses: Set<string>): boolean {
  return a.length > 0 && a.length <= 8 && a.every((x) => (x.type === "signup" ? x.who === null || !!cleanName(x.who) : x.who === null) &&
    /^\d{4}-\d{2}-\d{2}$/.test(x.date) && x.date >= today && x.date <= addDays(today, 60) && (x.courseId === null || (courses.has(x.courseId) && !isOther(x.courseId))));
}

/** Campo: el que dice; si no, el de los demás apuntados ese día cuando es único; si no, sin asignar. */
export function resolveCourse(want: string | null, date: string, signups: Signup[]): string | null {
  if (want) return want;
  const s = [...new Set(signups.filter((x) => x.date === date).map((x) => x.courseId))];
  return s.length === 1 ? s[0] : null;
}

export type Row = { date: string; courseId: string | null; name: string; key: string; at: number; booking?: boolean };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Listado para el grupo. sig: contenido por día, para saber si ha cambiado algo. */
export function buildList(rows: Row[], today: string, courseName: (id: string) => string, times: (date: string, courseId: string | null) => string[] = () => [], comments: (date: string, courseId: string | null, first: boolean, all: (string | null)[]) => string[] = () => []): { text: string; sig: Record<string, string> } {
  const out: string[] = [], sig: Record<string, string> = {};
  for (const date of [...new Set(rows.filter((r) => r.date >= today).map((r) => r.date))].sort()) {
    const day = rows.filter((r) => r.date === date).sort((a, b) => a.at - b.at), cs = [...new Set(day.map((r) => r.courseId))].sort((a, b) => (a ? 0 : 1) - (b ? 0 : 1) || String(a).localeCompare(String(b)));
    const h = cap(dayName(date, today));
    for (const c of cs) { const g = day.filter((r) => r.courseId === c), names = g.map((r) => r.name + (r.booking ? " (hora)" : "")), tt = times(date, c), cm = comments(date, c, c === cs[0], cs);
      out.push([h + (tt.length ? " " + join(tt, "y") : "") + (cs.length > 1 && c ? " · " + courseName(c).replace(/^(RC|Real Club( de Golf)?) /, "").replace(" · ", " ") : ""), "", ...names, ...(cm.length ? ["", ...cm.map((x) => `${MARK} ${x}`)] : [])].join("\n"));
      sig[date] = (sig[date] ? sig[date] + "|" : "") + (cs.length > 1 ? c + ":" : "") + (tt.length ? tt.join("+") + "#" : "") + g.map((r) => r.key + (r.booking ? "+h" : "")).join(",") + cm.map((x) => "§" + x).join(""); }
  }
  return { text: out.join("\n\n"), sig };
}
export function changed(prev: Record<string, string>, now: Record<string, string>, today: string): boolean {
  return [...new Set([...Object.keys(prev), ...Object.keys(now)])].some((d) => d >= today && prev[d] !== now[d]);
}
export const phoneOf = (id: string) => /^(\d+)@c\.us$/.exec(id || "")?.[1] ?? null;

const madridHour = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", hourCycle: "h23" });
const HOUR = /(?:^|\b(?:a|para) )(?:que|q|k) horas?\b/;
/** «¿A qué hora mañana?»: a qué hora se conectan para coger hora, no la del partido. «¿A qué hora jugamos?» sí pregunta por la del partido. */
export const asksBooking = (raw: string) => { const t = norm(raw); return HOUR.test(t) && !/\b(?:jug\w*|jueg\w*|sal\w*|tenemos|teneis|tenia\w*|hay|empez\w*|empiez\w*|partidos?|tee|comemos|comida|cen\w*)\b/.test(t); };
/** ¿La hora de este mensaje es la de conectarse a coger hora? Sí si lo pregunta él mismo, si es una hora suelta escrita por la tarde o noche o si contesta a quien lo preguntó. Varias horas («13 05 y 13 15») son siempre salidas. */
export function bookingHour(raw: string, at: number, before: { text: string; at: string }[]): boolean {
  if (asksBooking(raw)) return true;
  const t = readTimes(raw); if (t.times.length !== 1) return false;
  const h = +madridHour.format(new Date(at)); if (h >= 5 && h < 12) return false;     // las salidas se ponen a primera hora de la mañana
  const today = madridDay(at), d = takeDays(norm(t.rest), today), near = d.days.every((x) => x <= addDays(today, 1));
  if ((h >= 15 || h < 5) && near && !d.rest.replace(FILL, " ").replace(/\b(?:mejor|mas|quedamos|o|sobre|h|horas?)\b/g, " ").trim()) return true;      // y las de coger hora, la tarde o noche anterior
  let i = before.length - 1; while (i >= 0 && !asksBooking(before[i].text)) i--;
  if (i < 0) return false;
  const ago = at - Date.parse(before[i].at), answered = readTimes(before[i].text).times.length > 0 || before.slice(i + 1).some((x) => readTimes(x.text).times.length > 0);
  return ago < 2 * 36e5 || (ago < 6 * 36e5 && !answered);                          // más tarde, y ya contestado, es la salida que han conseguido
}
/** Lo que va delante de «a qué hora…»: «me apunto mañana. ¿A qué hora?». */
export const beforeAsk = (raw: string) => raw.replace(/[\s,.;¿(]*(?:\b(?:y|pero)\s+)?(?:\b(?:a|para)\s+)?(?<![\p{L}])(?:qu[eé]|q|k)\s+horas?(?!\p{L}).*$/isu, "").trim();

/** Aviso de la víspera: partidos que salen con n apuntados y quién coge hora. mode: hora (solo si falta gente para coger hora), partidos (cuántos y sueltos) o todo. null: nada que avisar. */
export function eveText(n: number, games: number, bookers: string[], mode: string): string | null {
  const m = games || matchCount(n), miss = m - bookers.length, loose = games ? 0 : m ? (n === 5 ? 1 : 0) : n, hay = m === 1 ? "hay 1 partido" : `hay ${m} partidos`; if (!n) return null;
  const ask = m && miss > 0 ? `${bookers.length ? `solo ${bookers.length > 1 ? "cogen" : "coge"} hora ${join(bookers, "y")}` : "nadie coge hora"}. ¿Quién coge ${bookers.length ? (miss > 1 ? `las otras ${miss}` : "la otra") : m > 1 ? `las ${m}` : "la hora"}? Escribid «cojo hora mañana».` : null;
  if (mode === "hora") return ask && `Mañana ${hay} y ${ask}`;
  const base = !m ? `Mañana ${n > 1 ? `hay ${n} apuntados` : "hay 1 apuntado"} y no sale partido` : `Mañana ${hay}${loose ? " y uno suelto" : ""}`;
  return mode === "todo" && ask ? `${base}. ${ask.charAt(0).toUpperCase() + ask.slice(1)}` : base + ".";
}
