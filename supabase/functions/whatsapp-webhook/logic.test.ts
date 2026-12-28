import { checkActions, type Ctx, madridDay, norm, parseRules, resolveCourse, takeDays, unclearIntent } from "./logic.ts";
const eq = (a: unknown, b: unknown, m: string) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${m}: ${x} ≠ ${y}`); };
const T = "2026-12-28";                                                    // lunes
const su = (pid: string, date: string, courseId: string | null = "ph-abajo") => ({ pid, date, courseId, booking: false });
const one: Ctx = { me: "yo", today: T, signups: [su("a", "2027-01-02")], recentDays: [] };
const two: Ctx = { ...one, signups: [su("a", "2027-01-02"), su("b", "2027-01-03")] };
const k = (t: string, c = one) => { const d = parseRules(t, c); return d.kind === "act" ? d.actions.map((a) => [a.type, a.date, a.courseId, a.shift, a.booking]) : d.kind === "ask" ? "ask:" + d.why : d.kind; };

Deno.test("altas", () => {
  eq(k("Me apunto"), [["signup", "2027-01-02", null, null, false]], "único día");
  eq(k("me apunto al sábado 👍"), [["signup", "2027-01-02", null, null, false]], "sábado");
  eq(k("Yo voy mañana por la tarde"), [["signup", "2026-12-29", null, "t", false]], "mañana / tarde");
  eq(k("me apunto el sábado por la mañana"), [["signup", "2027-01-02", null, "m", false]], "turno mañana");
  eq(k("me apunto a la de mañana"), [["signup", "2026-12-29", null, null, false]], "la de mañana"); eq(k("me borro de mañana"), [["drop", "2026-12-29", null, null, false]], "baja de mañana"); eq(k("me apunto a lo de mañana de tarde"), [["signup", "2026-12-29", null, "t", false]], "lo de mañana");
  eq(k("+1 domingo en Valderrama"), [["signup", "2027-01-03", "valderrama", null, false]], "+1");
  eq(k("Me apunto sábado y domingo"), [["signup", "2027-01-02", null, null, false], ["signup", "2027-01-03", null, null, false]], "dos días");
  eq(k("me apunto el sábado y cojo hora"), [["signup", "2027-01-02", null, null, true]], "coge hora");
  eq(k("apuntadme el 9 de enero a moraleja 2"), [["signup", "2027-01-09", "moraleja-2", null, false]], "fecha");
  eq(k("me apunto el sábado 9"), [["signup", "2027-01-09", null, null, false]], "sábado 9");
});
Deno.test("bajas", () => {
  eq(k("me borro del sábado"), [["drop", "2027-01-02", null, null, false]], "con día");
  eq(k("Me borro", { ...two, signups: [...two.signups, su("yo", "2027-01-03")] }), [["drop", "2027-01-03", null, null, false]], "su único día");
});
Deno.test("dudas: nunca actúa por reglas", () => {
  eq(k("me apunto", two), "claude", "dos días abiertos");
  eq(k("me apunto", { ...one, recentDays: ["2027-01-03"] }), "claude", "se hablaba de otro día");
  eq(k("+1"), "claude", "+1 suelto"); eq(k("voy"), "claude", "voy suelto");
  eq(k("no me apunto el sábado"), "claude", "negación"); eq(k("¿me apunto el sábado?"), "claude", "pregunta");
  eq(k("me apunto el sábado con un invitado"), "claude", "invitado"); eq(k("me apunto si no llueve el sábado"), "claude", "condición");
  eq(k("apunta a Willy el sábado"), "claude", "otro jugador"); eq(k("me apunto a la cena del sábado"), "claude", "cena");
  eq(k("Feliz Navidad a todos"), "ignore", "charla"); eq(k("jajaja"), "ignore", "risa"); eq(k("yo el sábado ceno fuera"), "claude", "resto");
  eq(k("me apunto el sábado", { ...one, me: null }), "ask:phone", "teléfono desconocido");
});
Deno.test("auxiliares", () => {
  eq(["me apunto", "me apunto el sábado con un invitado", "me apunto a la cena", "no me apunto", "¿me apunto?", "voy"].map(unclearIntent), [true, true, false, false, false, false], "sin Claude");
  eq(takeDays(norm("el miércoles 30 o el 31/12"), T).days, ["2026-12-31", "2026-12-30"], "días");
  eq(takeDays("sabado", "2027-01-02").days, ["2027-01-02"], "hoy es sábado");
  eq(madridDay(Date.parse("2026-12-28T23:30:00Z")), "2026-12-29", "zona horaria");
  eq(resolveCourse(null, "2027-01-02", one.signups), "ph-abajo", "campo del día");
  eq(resolveCourse(null, "2027-01-02", [su("a", "2027-01-02"), su("b", "2027-01-02", "valderrama")]) === undefined, true, "varios campos");
  const a = { type: "drop" as const, pid: "a", date: "2027-01-02", courseId: null, shift: null, booking: false };
  eq(checkActions([a], "yo", T, new Set(["a", "yo"]), new Set()), false, "baja de otro");
  eq(checkActions([{ ...a, type: "signup" }], "yo", T, new Set(["a", "yo"]), new Set()), true, "alta de otro");
});
