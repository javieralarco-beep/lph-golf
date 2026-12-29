import { asksBooking, eveText, beforeAsk, bookingHour, buildList, changed, checkActions, commentDays, courseOfTimes, matchCount, type Ctx, findPeople, isCommand, isNick, labels, pickAnswer, question, madridDay, norm, parseList, parseRules, readList, readResults, readTimes, resolveCourse, takeDays, takeTimes, unclearIntent, yesNo } from "./logic.ts";
const eq = (a: unknown, b: unknown, m: string) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${m}: ${x} ≠ ${y}`); };
const T = "2026-12-28";                                                    // lunes
const su = (pid: string, date: string, courseId: string | null = "ph-abajo") => ({ pid, date, courseId, booking: false });
const one: Ctx = { me: "yo", today: T, signups: [su("a", "2027-01-02")], recentDays: [] };
const two: Ctx = { ...one, signups: [su("a", "2027-01-02"), su("b", "2027-01-03")] };
const k = (t: string, c = one) => { const d = parseRules(t, c); return d.kind === "act" ? d.actions.map((a) => [a.who ? a.type + " " + a.who : a.type, a.date, a.courseId, a.shift, a.booking]) : d.kind === "ask" ? "ask:" + d.why : d.kind; };

Deno.test("altas", () => {
  eq(k("Me apunto"), [["signup", "2027-01-02", null, null, false]], "único día");
  eq(k("me apunto al sábado 👍"), [["signup", "2027-01-02", null, null, false]], "sábado");
  eq(k("Yo voy mañana por la tarde"), [["signup", "2026-12-29", null, "t", false]], "mañana / tarde");
  eq(k("me apunto el sábado por la mañana"), [["signup", "2027-01-02", null, "m", false]], "turno mañana");
  eq(k("me apunto a la de mañana"), [["signup", "2026-12-29", null, null, false]], "la de mañana"); eq(k("me borro de mañana"), [["drop", "2026-12-29", null, null, false]], "baja de mañana"); eq(k("me apunto a lo de mañana de tarde"), [["signup", "2026-12-29", null, "t", false]], "lo de mañana");
  eq(k("+1 domingo en Moraleja 3"), [["signup", "2027-01-03", "moraleja-3", null, false]], "+1"); eq([k("me apunto el sábado en Valderrama"), k("me apunto el sábado en Sotogrande")], ["ignore", "ignore"], "van aparte");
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
eq(k("me apunto a la cena del sábado"), "claude", "cena");
  eq(k("Feliz Navidad a todos"), "ignore", "charla"); eq(k("jajaja"), "ignore", "risa"); eq(k("yo el sábado ceno fuera"), "claude", "resto");
  eq(k("me apunto el sábado", { ...one, me: null }), "ask:phone", "teléfono desconocido");
});
Deno.test("auxiliares", () => {
  eq(["me apunto", "me apunto el sábado con un invitado", "me apunto a la cena", "no me apunto", "¿me apunto?", "voy"].map(unclearIntent), [true, true, false, false, false, false], "sin Claude");
  eq(takeDays(norm("el miércoles 30 o el 31/12"), T).days, ["2026-12-31", "2026-12-30"], "días");
  eq(takeDays("sabado", "2027-01-02").days, ["2027-01-02"], "hoy es sábado");
  eq(madridDay(Date.parse("2026-12-28T23:30:00Z")), "2026-12-29", "zona horaria");
  eq(resolveCourse(null, "2027-01-02", one.signups), "ph-abajo", "campo del día");
  eq(resolveCourse(null, "2027-01-02", [su("a", "2027-01-02"), su("b", "2027-01-02", "ph-arriba")]), null, "varios campos");
  const a = { type: "drop" as const, who: "Diego" as string | null, date: "2027-01-02", courseId: null, shift: null, booking: false };
  eq(checkActions([a], T, new Set()), false, "baja de otro"); eq(checkActions([{ ...a, who: null }], T, new Set()), true, "baja propia");
  eq(checkActions([{ ...a, type: "signup" }], T, new Set()), true, "alta de otro");
});
Deno.test("otros jugadores e invitados", () => {
  const o = (t: string, c = one) => { const d = parseRules(t, c); return d.kind === "act" ? d.actions.map((a) => a.who + " " + a.date) : d.kind; };
  eq(o("Se apunta Íñigo Pérez el sábado"), ["Íñigo Pérez 2027-01-02"], "se apunta X"); eq(o("apunta a Willy y a Vega el domingo"), ["Willy 2027-01-03", "Vega 2027-01-03"], "dos");
  eq(o("Pepe se apunta el sábado"), ["Pepe 2027-01-02"], "X se apunta"); eq(o("se apunta Diego"), ["Diego 2027-01-02"], "único día"); eq(o("se apunta Diego", two), "claude", "sin día");
  eq(o("apunto a la cena del sábado"), "claude", "cena"); eq(o("¿se apunta Diego el sábado?"), "claude", "pregunta");
});
Deno.test("listados", () => {
  const l = (t: string, today = T) => parseList(t, today)?.map((a) => a.date.slice(5) + " " + a.who + (a.courseId ? "@" + a.courseId : "")) ?? null;
  eq(l("Sábado\nDiego\nVega \nJavier\n\nDomingo \nJavier \nBorja E\nDiego "), ["01-02 Diego", "01-02 Vega", "01-02 Javier", "01-03 Javier", "01-03 Borja E", "01-03 Diego"], "formato habitual");
  eq(l("Buenos días!\n*Sábado 2* ⛳\n1. Diego\n2) Vega 👍\n- Pepe (inv.)\nfaltan 2\n10:30\n4."), ["01-02 Diego", "01-02 Vega", "01-02 Pepe"], "con números y ruido");
  eq(l("Sábado: Diego, Vega y Javier"), ["01-02 Diego", "01-02 Vega", "01-02 Javier"], "en una línea");
  eq(l("Sábado · Puerta de Hierro Arriba\nDiego"), ["01-02 Diego@ph-arriba"], "con campo");
  eq(l("Sábado\nDiego\n\nDomingo\nVega", "2027-01-03"), ["01-03 Vega"], "sábado ya pasado");
  eq(l("Viernes\nDiego\nSábado\nVega\nDomingo\nJavier", "2027-01-02"), ["01-02 Vega", "01-03 Javier"], "viernes ya pasado");
  eq(l("El sábado jugamos en casa\ntraed bolas"), null, "no es un listado"); eq(l("me apunto el sábado"), null, "frase");
  eq(parseRules("Sábado Valderrama\nDiego", one).kind, "ignore", "listado de Valderrama");
});
Deno.test("horas y comentarios", () => {
  const l = (t: string) => { const r = readList(t, T)!; return [r.actions.map((a) => a.who + (a.booking ? "+h" : "") + (a.shift ? "@" + a.shift : "")).join(), r.tees.map((x) => x.times.join("/")).join(), r.notes.map((n) => n.who + "=" + n.text).join()]; };
  eq(l("Jueves 12:25\n\nDiego (hora)\nJavier hora\nVega (llega tarde, sobre las 12)\nVilla - solo por la mañana"), ["Diego+h,Javier+h,Vega,Villa@m", "12:25", "Vega=llega tarde, sobre las 12"], "listado");
  eq(l("Jueves\n12.25\nDiego coge hora\nVega (12:35)\nfalta hora"), ["Diego+h,Vega", "12:25/12:35", ""], "hora suelta"); eq(l("Jueves: Diego (hora), Vega"), ["Diego+h,Vega", "", ""], "en una línea");
  eq(l("Jueves 31/12 a las 10\nDiego\nllegamos tarde"), ["Diego", "10:00", ""], "a las 10");
  eq(["a las 9", "a las 3", "21:30", "12h25", "31/12", "sale 1", "9.30h"].map((x) => takeTimes(x).times.join()), ["09:00", "15:00", "", "12:25", "", "", "09:30"], "horas");
  const p = (t: string, c = one) => { const d = parseRules(t, c); return d.kind === "act" ? [d.actions.length, d.tees?.[0]?.times.join() ?? "", d.notes?.length ?? 0, d.actions.some((a) => a.booking)] : d.kind; };
  eq([p("tenemos hora el jueves a las 12:25"), p("Jueves 12:25"), p("me apunto el jueves a las 12:25"), p("llego el jueves a las 12:25 al club")], [[0, "12:25", 0, false], [0, "12:25", 0, false], [1, "12:25", 0, false], "ignore"], "frases con hora");
  eq([p("me apunto el sábado, pero llego justo"), p("me apunto el sábado pero solo 9 hoyos"), p("me apunto el sábado, si no llueve"), p("cojo hora el sábado"), p("cojo hora el sábado", { ...one, signups: [su("yo", "2027-01-02")] })], [[1, "", 1, false], [1, "", 1, false], "claude", "claude", [1, "", 0, true]], "con comentario");
  const c = (t: string, o = ["2027-01-02"]) => commentDays(t, T, o, []).map((d) => d.slice(5)).join();
  eq([c("Voy a comer el sábado pero no a jugar"), c("No voy a poder el sábado"), c("Llego sobre las 10"), c("jajaja qué bueno"), c("¿quién juega el sábado?"), c("Voy a hacer unas pruebas de conectar el chat con la app"), c("el domingo ceno fuera"), c("Llego sobre las 10", ["2027-01-02", "2027-01-03"]), c("sábado en Valderrama gran día"), c("Pero como LPH Golf es una señorita androide, seguro que domina el francés")], ["01-02", "01-02", "", "", "", "", "", "", "", ""].map((x, i) => i === 2 ? "01-02" : x), "comentarios");
});
Deno.test("horas de salida del chat", () => {
  const r = (t: string) => readTimes(t).times.join(" ");
  eq(["13 05 y 13 15", "13 10 20 y 30", "13:10, 20 y 30", "1305 1315", "13.05/13.15", "13 50 14 00 10", "14 45 15 05", "10 05 10 15", "10 00 10 20", "9 30", "jueves 31 13 05 y 15", "31/12 13 05", "2 de enero 10 30", "13 05\n13 15", "sábado 9 10:30"].map(r),
    ["13:05 13:15", "13:10 13:20 13:30", "13:10 13:20 13:30", "13:05 13:15", "13:05 13:15", "13:50 14:00 14:10", "14:45 15:05", "10:05 10:15", "10:00 10:10 10:20", "09:30", "13:05 13:15", "13:05", "10:30", "13:05 13:15", "10:30"], "formas");
  eq(["644 79 85 96", "somos 12", "faltan 2", "31/12", "hice 82 y 79", "sábado 9", "3 de enero"].map(r), ["", "", "", "", "", "", ""], "no son horas");
  eq([["13:05", "13:15"], ["13:10", "13:20"], ["13:05", "13:10"]].map(courseOfTimes), ["ph-abajo", "ph-arriba", null], "campo");
  const p = (t: string) => { const d = parseRules(t, one); return d.kind === "act" ? d.tees?.map((x) => [x.date, x.courseId, x.times.join(" ")]) : d.kind; };
  eq([p("13 05 y 13 15"), p("Jueves 13 10 20 y 30"), p("tenemos hora mañana abajo 13 05 y 13 15"), p("Valderrama 10 30"), p("somos 10 15 como mucho")], [[[null, null, "13:05 13:15"]], [["2026-12-31", null, "13:10 13:20 13:30"]], [["2026-12-29", "ph-abajo", "13:05 13:15"]], "ignore", "ignore"], "mensajes");
  eq(readList("Jueves 13 05 y 13 15\nDiego\nVega", T)!.tees[0].times, ["13:05", "13:15"], "en la cabecera de un listado");
  eq(["Sí", "si por favor", "Vale, sortea", "que sortee la app", "ok 👍", "no", "no gracias", "sí pero mañana", "si jugamos nos vemos", "sábado"].map(yesNo), ["yes", "yes", "yes", "yes", "yes", "no", "no", null, null, null], "sí o no");
  eq([2, 3, 4, 5, 6, 7, 8, 9, 11, 12].map(matchCount), [0, 1, 1, 1, 2, 2, 2, 3, 3, 3], "partidos");
});
Deno.test("nombres", () => {
  const P = [["diego", "Diego Fernandez Henestrosa", "Diego"], ["vega", "Jorge Vega", "Vega"], ["villa", "Jorge Villavecchia", "Villa"], ["borjae", "Borja Espinosa dl Monteros", "Swinazo"], ["borjar", "Borja de la Rosa", "BdlR"],
    ["dorn", "Fernando D´Ornellas", "Dorn"], ["vic", "Fernando Sainz de Vicuña", "Fernando V."], ["ema", "Emanuele Bonomi", "Ema"], ["jv", "Javier Alarco", "Javier"]].map(([id, name, short]) => ({ id, name, short }));
  const f = (q: string) => findPeople(q, P).join();
  eq(["Diego", "vega", "Borja E", "Borja de la Rosa", "Dornelas", "Fernando V", "Vicuña", "Vilavechia", "Emanuele", "Swinazo"].map(f), ["diego", "vega", "borjae", "borjar", "dorn", "vic", "vic", "villa", "ema", "borjae"], "encajan");
  eq([f("Borja"), f("Jorge"), f("Diego López"), f("Pepe"), f("Jo")], ["borjae,borjar", "vega,villa", "", "", ""], "ambiguos o desconocidos");
});
Deno.test("preguntar cuál es", () => {
  const B = [["e", "Borja Espinosa dl Monteros", "Swinazo"], ["r", "Borja de la Rosa", "BdlR"]].map(([id, name, short]) => ({ id, name, short }));
  eq(labels(B), ["Borja E", "Borja R"], "iniciales"); eq(labels([{ id: "a", name: "Jorge Vega" }, { id: "b", name: "Jorge Villavecchia" }]), ["Jorge Vega", "Jorge Villavecchia"], "misma inicial");
  eq(question("Borja", ["2027-01-03", "2027-01-02"], labels(B), T), "¿Qué Borja se apunta el sábado y el domingo? ¿Borja E o Borja R?", "pregunta");
  eq(["E", "Borja E", "el de la Rosa", "es Espinosa", "Swinazo", "Borja", "jajaja", "vale", "sí", "no", "los dos"].map((t) => pickAnswer(t, "Borja", B)), ["e", "e", "r", "e", "e", null, null, null, null, null, null], "respuestas");
  eq([isNick("Borja E", B[0]), isNick("Borja Espinoza", B[0])], [true, false], "apodo sin erratas");
});
Deno.test("listado de salida", () => {
  const rows = [["2027-01-02", "Diego", 1], ["2027-01-02", "Vega", 2], ["2027-01-03", "Javier", 3], ["2027-01-09", "Villa", 4]].map(([date, name, at]) => ({ date: String(date), name: String(name), key: String(name), at: Number(at), courseId: null }));
  const b = buildList(rows, T, String);
  eq(b.text, "Sábado\n\nDiego\nVega\n\nDomingo\n\nJavier\n\nSábado 9 de enero\n\nVilla", "texto");
  eq(parseList(b.text, T)!.map((a) => a.date + a.who), rows.map((r) => r.date + r.name), "se vuelve a leer igual");
  const c = buildList([{ ...rows[0], booking: true }, rows[1]], T, String, () => ["12:25", "12:35"]); eq(c.text, "Sábado 12:25 y 12:35\n\nDiego (hora)\nVega", "con horas");
  eq(readList(c.text, T), { actions: [["Diego", true], ["Vega", false]].map(([who, booking]) => ({ type: "signup", who, date: "2027-01-02", courseId: null, shift: null, booking })), tees: [{ date: "2027-01-02", courseId: null, times: ["12:25", "12:35"], exact: true }], notes: [] }, "horas: se vuelve a leer igual"); eq(changed(b.sig, c.sig, T), true, "una hora es un cambio");
  const n = buildList(rows.slice(0, 2), T, String, undefined, () => ["Diego: Llego el domingo a las 12:25"]); eq(n.text, "Sábado\n\nDiego\nVega\n\n💬 Diego: Llego el domingo a las 12:25", "con comentarios");
  eq(readList(n.text, T), { ...readList("Sábado\nDiego\nVega", T) }, "los comentarios no se vuelven a leer"); eq(changed(buildList(rows.slice(0, 2), T, String).sig, n.sig, T), true, "un comentario es un cambio");
  eq(changed(b.sig, buildList(rows, "2027-01-03", String).sig, "2027-01-03"), false, "pasar de día no es un cambio"); eq(changed(b.sig, buildList(rows.slice(1), T, String).sig, T), true, "una baja sí");
  eq(["Envíalo a la app", "Súbelo a la app", "manda el listado", "envíalo a la app por favor", "envíalo", "manda fotos", "te lo envío a la app"].map(isCommand), [true, true, true, true, false, false, false], "comando");
});
Deno.test("resultados stableford", () => {
  const r = (t: string, d = "2027-01-04") => { const x = readResults(t, d); return x && [x.date, ...x.rows.map((y) => y.who + "=" + y.pts)].join(); };   // lunes
  const want = ",Borja e=36,Diego=32,Vega=31,Sami=32";
  for (const t of ["Borja e 36\nDiego 32 \nVega 31\nSami 32", "Borja e 36, Diego 32, Vega 31 y Sami 32", "Borja e 36 Diego 32 Vega 31 Sami 32", "Resultados\n1. Borja e: 36 pts\n2. Diego - 32\n3. Vega (10) 31 puntos\n4. Sami 32p 🏆\n\nGran día"]) eq(r(t), want, t);
  eq([r("Domingo\nDiego 32\nVega 31"), r("Ayer\nDiego 32\nVega 31"), r("Martes\nDiego 32\nVega 31"), r("Sami 32")], ["2027-01-03,Diego=32,Vega=31", "2027-01-03,Diego=32,Vega=31", "2026-12-29,Diego=32,Vega=31", ",Sami=32"], "con día: siempre el último que pasó");
  for (const t of ["Diego 8\nVega 10\nJavier 11", "Jueves 31\nDiego\nVega", "13 05 y 13 15", "Salida 13 10 20 y 30", "Diego 20€\nVega 20€", "Mañana\nDiego 32\nVega 31", "Llego a las 13 30", "¿Diego 32?", "Jueves 13 05\nDiego\nVega"]) eq(r(t), null, t);
});
Deno.test("el día 6", () => {
  eq(["Apúntame el día 6", "me apunto el día 6 de enero", "me apunto el miércoles día 6", "me apunto el día 30", "me borro del día 2"].map((t) => { const d = parseRules(t, { ...one, signups: [su("yo", "2027-01-02")] }); return d.kind === "act" ? d.actions.map((a) => a.type[0] + a.date).join() : d.kind; }), ["s2027-01-06", "s2027-01-06", "s2027-01-06", "s2026-12-30", "d2027-01-02"], "día del mes");
});
Deno.test("hora de coger hora", () => {
  eq(["A que hora mañana", "¿A qué hora mañana?", "A q hora mañana 8:00", "¿Qué hora mañana?", "¿A qué hora jugamos mañana?", "a que hora salimos", "Mañana 13 05", "Cojo hora mañana"].map(asksBooking), [true, true, true, true, false, false, false, false], "pregunta");
  eq(["A que hora mañana 8:00", "me apunto mañana. ¿A qué hora?", "me apunto mañana, a que hora"].map(beforeAsk), ["", "me apunto mañana", "me apunto mañana"], "delante");
  const q = { text: "A que hora mañana", at: "2026-12-28T18:00:00Z" }, a = { text: "8:00", at: "2026-12-28T18:05:00Z" }, at = (h: number) => Date.parse("2026-12-28T18:00:00Z") + h * 36e5;
  eq([bookingHour("8:00", at(0.1), [q]), bookingHour("Mañana a las 8:30", at(1), [q, a]), bookingHour("a las 9", at(4), [q]), bookingHour("13 05 y 13 15", at(0.5), [q]), bookingHour("13 05", at(12.5), [q])], [true, true, true, false, false], "respuestas");
  const m = (h: string) => Date.parse(`2026-12-28T${h}:00Z`);                    // en Madrid, una hora más
  eq([["13 05", "06:30"], ["Mañana a las 8", "19:00"], ["8:30", "20:00"], ["13 05", "13:00"], ["Jueves 13 05", "19:00"], ["mañana salimos a las 13:05", "19:00"], ["me apunto mañana, llego a las 12", "19:00"]].map(([t, h]) => bookingHour(t, m(h), [])), [false, true, true, false, false, false, false], "según cuándo se escribe");
  eq(bookingHour("13 05", m("07:00"), [{ text: "a que hora mañana", at: "2026-12-28T06:30:00Z" }]), false, "por la mañana es la salida");
});
Deno.test("aviso de la víspera", () => {
  const h = "Escribid «cojo hora mañana».";
  eq([[8, ["Javier"]], [8, []], [4, []], [12, ["Javier", "Vega"]], [8, ["Javier", "Vega"]], [2, []], [0, []]].map(([n, b]) => eveText(n as number, 0, b as string[], "hora")),
    [`Mañana hay 2 partidos y solo coge hora Javier. ¿Quién coge la otra? ${h}`, `Mañana hay 2 partidos y nadie coge hora. ¿Quién coge las 2? ${h}`, `Mañana hay 1 partido y nadie coge hora. ¿Quién coge la hora? ${h}`, `Mañana hay 3 partidos y solo cogen hora Javier y Vega. ¿Quién coge la otra? ${h}`, null, null, null], "hora");
  eq([eveText(5, 0, ["Javier"], "partidos"), eveText(2, 0, [], "todo"), eveText(8, 0, ["Javier"], "todo")], ["Mañana hay 1 partido y uno suelto.", "Mañana hay 2 apuntados y no sale partido.", `Mañana hay 2 partidos. Solo coge hora Javier. ¿Quién coge la otra? ${h}`], "otros modos");
});
