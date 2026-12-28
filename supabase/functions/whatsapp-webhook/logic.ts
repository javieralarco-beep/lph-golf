// Lógica pura del bot de WhatsApp (sin red ni base de datos): se prueba con logic.test.ts
export type Signup = { pid: string; date: string; courseId: string | null; booking: boolean; guest?: boolean };
export type Action = { type: "signup" | "drop"; pid: string; date: string; courseId: string | null; shift: "m" | "t" | null; booking: boolean };
export type Decision = { kind: "act"; actions: Action[] } | { kind: "ask"; why: string } | { kind: "ignore" } | { kind: "claude" };
export type Ctx = { me: string | null; today: string; signups: Signup[]; recentDays: string[] };   // recentDays: días de los que se ha hablado hace poco

export const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9+/ ]+/g, " ").replace(/\s+/g, " ").trim();
export const addDays = (d: string, n: number) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const madrid = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" });
export const madridDay = (ms: number) => madrid.format(new Date(ms));

const WD = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
const MON = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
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
  const pre = "(?:(?:para|el|este|del|de) )*";
  let r = t.replace(new RegExp(`\\b${pre}(?:(?:${WD.join("|")}) )?(\\d{1,2})(?: de (${MON.join("|")})|/(\\d{1,2}))(?!\\d)`, "g"), (m, dd, mon, mm) => { const d = make(+dd, mon ? MON.indexOf(mon) + 1 : +mm); return d ? add(d) : m; });
  r = r.replace(new RegExp(`\\b${pre}(${WD.join("|")})(?: (?:dia )?(\\d{1,2}))?\\b`, "g"), (m, w, dd) => {
    const near = addDays(today, (WD.indexOf(w) - dow + 7) % 7);
    if (!dd) return add(near);
    for (let k = 0; k < 6; k++) { const d = addDays(near, 7 * k); if (+d.slice(8) === +dd) return add(d); }   // «sábado 9»
    return m; });
  r = r.replace(/\b(?:para )?pasado manana\b/g, () => add(addDays(today, 2)));
  r = r.replace(/\b(?:(?:para|el|lo|de) )*(?<!la |por )manana\b/g, () => add(addDays(today, 1))).replace(/\b(?:para )?hoy\b/g, () => add(today));
  return { days, rest: r.replace(/\s+/g, " ").trim() };
}

const NO = /\b(no|ni|nadie|si no|depende|quizas?|igual|creo|duda|a lo mejor|puede que|invitad[oa]s?|con|quien|cuantos|alguien|\?)\b/;
const DROP = /\b(me borro|borradme|borrame|me doy de baja|dadme de baja|dame de baja|me quito|quitadme|quitame|me desapunto|desapuntadme|desapuntame|me caigo|me bajo)\b/;
const STRONG = /\b((?:yo )?me apunto|apuntadme|apuntame|contad conmigo|cuenta conmigo|contar conmigo)\b/;
const WEAK = /(^| )(yo voy|voy|yo juego|juego|yo|\+ ?1|me sumo|presente)(?= |$)/;
const BOOK = /\b(?:y )?(?:yo )?(?:cojo|voy a coger|pongo) (?:la )?hora\b/;
const FILL = /\b(yo|tambien|gracias|por favor|porfa|al|a|el|en|para|y|ok|vale|hola|buenas|buenos dias|buenas tardes|chicos|señores|partido|golf|lista|la|del|de|si|ahi|abrazos?|un|saludos)\b/g;
/** Filtro previo: solo estos mensajes pueden llegar a Claude. */
const MAYBE = /\b(apunt\w*|borr\w*|desapunt\w*|baja|quit\w*|juego|jugar|juega\w*|jugamos|voy|vamos|vais|cont\w* conmigo|me sumo|sumo|me caigo|me bajo|no puedo|no voy|no llego|me uno|dentro|fuera|presente|plaza|hueco|coger hora|cojo hora|partido)\b|\+ ?\d/;

export function parseRules(raw: string, c: Ctx): Decision {
  const t = norm(raw);
  if (!t || raw.length > 700) return { kind: "ignore" };
  const maybe: Decision = MAYBE.test(t) ? { kind: "claude" } : { kind: "ignore" };
  if (raw.includes("?") || NO.test(t)) return maybe;
  let shift: "m" | "t" | null = null;
  let s = t.replace(/\b(?:por la (manana|tarde)|de (tarde))\b/g, (_m, x, y) => { shift = (x || y) === "tarde" ? "t" : "m"; return " "; }).replace(/\s+/g, " ").trim();
  const dd = takeDays(s, c.today); s = dd.rest;
  let courseId: string | null = null, nCourses = 0;
  for (const [re, id] of COURSES) s = s.replace(re, (_m, n) => { nCourses++; courseId = id === "moraleja-" ? id + n : id; return " "; });
  const booking = BOOK.test(s); s = s.replace(BOOK, " ");
  const drop = DROP.test(s), strong = STRONG.test(s), weak = !drop && !strong && WEAK.test(s);
  if (Number(drop) + Number(strong) + Number(weak) !== 1) return maybe;
  s = s.replace(drop ? DROP : strong ? STRONG : WEAK, " ").replace(FILL, " ").trim();
  if (s || nCourses > 1) return maybe;                                    // queda algo sin entender: que lo lea Claude
  if (!c.me) return dd.days.length || !weak ? { kind: "ask", why: "phone" } : { kind: "ignore" };
  let days = dd.days;
  if (!days.length) {
    const mine = [...new Set(c.signups.filter((x) => x.pid === c.me && x.date >= c.today).map((x) => x.date))];
    const open = [...new Set(c.signups.filter((x) => x.date >= c.today).map((x) => x.date))];
    if (drop && mine.length === 1 && c.recentDays.every((d) => d === mine[0])) days = mine;
    else if (strong && open.length === 1 && c.recentDays.every((d) => d === open[0])) days = open;
    else return { kind: "claude" };
  }
  return { kind: "act", actions: days.map((date) => ({ type: drop ? "drop" : "signup", pid: c.me!, date, courseId, shift, booking })) };
}

/** Quiere apuntarse o borrarse pero las reglas no saben qué hacer (sin Claude): se le pide que lo diga con el día. */
export function unclearIntent(raw: string): boolean {
  const t = norm(raw);
  return raw.length <= 200 && !raw.includes("?") && (STRONG.test(t) || DROP.test(t)) && !/\b(no|cen\w*|com(?:ida|er|emos)|copas?|padel|viaje|chat|grupo)\b/.test(t);
}

/** Comprueba lo que propone Claude: solo datos que existen, y bajas únicamente de quien escribe. */
export function checkActions(a: Action[], me: string, today: string, pids: Set<string>, courses: Set<string>): boolean {
  return a.length > 0 && a.length <= 4 && a.every((x) => (x.type === "signup" || x.pid === me) && pids.has(x.pid) &&
    /^\d{4}-\d{2}-\d{2}$/.test(x.date) && x.date >= today && x.date <= addDays(today, 60) && (x.courseId === null || courses.has(x.courseId)));
}

/** Campo: el que dice; si no, el de los demás apuntados ese día cuando es único. undefined = hay varios y hay que preguntar. */
export function resolveCourse(want: string | null, date: string, signups: Signup[]): string | null | undefined {
  if (want) return want;
  const s = [...new Set(signups.filter((x) => x.date === date).map((x) => x.courseId).filter(Boolean))];
  return s.length > 1 ? undefined : (s[0] ?? null);
}
export const phoneOf = (id: string) => /^(\d+)@c\.us$/.exec(id || "")?.[1] ?? null;
