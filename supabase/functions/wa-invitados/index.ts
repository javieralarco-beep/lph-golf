// LPH Golf: WhatsApp a los invitados comunes por la API oficial (Cloud API de Meta).
// Se publica SIN comprobación de JWT (verify_jwt = false), porque Meta no puede mandarlo; cada entrada se comprueba aquí:
//   GET                      alta del webhook en Meta (WA_VERIFY_TOKEN)
//   POST de Meta             firma con WA_APP_SECRET: «no más» y mensajes que no llegaron
//   POST con x-lph-cron      el reloj de la base: enlaces de las 8:30
//   POST de la app           {game, pdf} con la sesión de un miembro: resultados al terminar el partido
// Claves, en Edge Functions › Secrets: WA_TOKEN, WA_PHONE_ID, WA_APP_SECRET, WA_VERIFY_TOKEN. Sin ellas no se envía nada.
const env = (k: string) => Deno.env.get(k) || "";
const GRAPH = () => env("WA_GRAPH") || "https://graph.facebook.com/v23.0";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

async function rpc(fn: string, args: Record<string, unknown> = {}, auth?: string) {
  const key = auth ? env("SUPABASE_ANON_KEY") : env("SUPABASE_SERVICE_ROLE_KEY");
  const r = await fetch(`${env("SUPABASE_URL")}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: key, Authorization: auth || `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify(args) });
  const t = await r.text(); if (!r.ok) throw new Error(`${fn}: ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}
async function graph(path: string, body: BodyInit, type?: string) {
  const r = await fetch(`${GRAPH()}/${env("WA_PHONE_ID")}/${path}`, { method: "POST", headers: { Authorization: `Bearer ${env("WA_TOKEN")}`, ...(type ? { "Content-Type": type } : {}) }, body });
  const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d?.error?.message || `whatsapp ${r.status}`);
  return d;
}
const template = (to: string, name: string, components: unknown[]) => graph("messages", JSON.stringify({ messaging_product: "whatsapp", to, type: "template", template: { name, language: { code: "es" }, components } }), "application/json");

type Row = { guest_id: string; ref: string; phone: string; token?: string };
async function sendAll(kind: string, rows: Row[], send: (r: Row) => Promise<any>) {      // apunta cada envío; el que falla queda libre para reintentarlo
  let sent = 0, failed = 0;
  for (const r of rows) {
    let id: string | null = null, err: string | null = null;
    try { id = (await send(r))?.messages?.[0]?.id || null; if (!id) err = "sin id"; } catch (e) { err = String((e as Error)?.message || e); }
    id ? sent++ : failed++; if (err) console.error(kind, r.guest_id, err);
    await rpc("wa_result", { p_kind: kind, p_guest: r.guest_id, p_ref: r.ref, p_wamid: id, p_error: err });
  }
  return { sent, failed };
}

async function signed(raw: Uint8Array, header: string) {
  const secret = env("WA_APP_SECRET"), hex = header.replace(/^sha256=/, ""); if (!secret || !/^[0-9a-f]{64}$/.test(hex)) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("HMAC", key, Uint8Array.from(hex.match(/../g)!, (x) => parseInt(x, 16)), raw);
}
export function saysStop(t: string) {                                                   // «No más», «no quiero más, gracias», «stop», «baja»; no «no, más tarde»
  const s = t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z ]/g, " ").replace(/\b(por favor|porfa|gracias)\b/g, " ").replace(/\s+/g, " ").trim();
  return s.length <= 40 && (/^no\b.*\bmas$/.test(s) || /^(stop|baja)$/.test(s));
}
async function webhook(body: any) {
  for (const e of body?.entry || []) for (const c of e?.changes || []) {
    for (const m of c?.value?.messages || []) { const t = m?.text?.body ?? m?.button?.text ?? ""; if (m?.from && saysStop(String(t))) await rpc("wa_optout", { p_phone: String(m.from) }); }
    for (const s of c?.value?.statuses || []) if (s?.status === "failed") await rpc("wa_failed", { p_wamid: String(s.id), p_error: s.errors?.[0]?.title || "failed" });
  }
}

export async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (req.method === "GET") { const q = new URL(req.url).searchParams, v = env("WA_VERIFY_TOKEN");
      return v && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === v ? new Response(q.get("hub.challenge") || "") : new Response("no", { status: 403 }); }
    if (req.method !== "POST") return json({ error: "method" }, 405);
    const raw = new Uint8Array(await req.arrayBuffer()); if (raw.length > 3_000_000) return json({ error: "too_big" }, 413);
    const parse = () => JSON.parse(new TextDecoder().decode(raw));

    const sig = req.headers.get("x-hub-signature-256");
    if (sig) { if (!(await signed(raw, sig))) return json({ error: "bad_signature" }, 403); await webhook(parse()); return json({ ok: true }); }

    const ready = !!(env("WA_TOKEN") && env("WA_PHONE_ID")), cron = req.headers.get("x-lph-cron");
    if (cron) {
      if (!(await rpc("wa_cron_ok", { p_secret: cron }))) return json({ error: "forbidden" }, 403);
      if (!ready) return json({ error: "no_cfg" });
      return json(await sendAll("link", await rpc("wa_take_links"), (r) => template(r.phone, "lph_partido_hoy", [{ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: r.token }] }])));
    }

    const auth = req.headers.get("authorization") || "";
    if (!auth || !(await rpc("is_member", {}, auth).catch(() => false))) return json({ error: "forbidden" }, 403);
    if (!ready) return json({ error: "no_cfg" });
    const { game, pdf } = parse(); let bytes: Uint8Array;
    try { bytes = Uint8Array.from(atob(String(pdf)), (c) => c.charCodeAt(0)); } catch { return json({ error: "bad_pdf" }, 400); }
    if (typeof game !== "string" || new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") return json({ error: "bad_pdf" }, 400);
    const rows: Row[] = await rpc("wa_take_results", { p_game: game }); if (!rows.length) return json({ sent: 0, failed: 0 });
    let media: Promise<any> | null = null;                                              // el PDF se sube una vez y sirve para todos los invitados del partido
    const upload = () => media ||= (() => { const f = new FormData(); f.set("messaging_product", "whatsapp"); f.set("type", "application/pdf"); f.set("file", new Blob([bytes as BlobPart], { type: "application/pdf" }), "resultados-LPH.pdf"); return graph("media", f); })();
    return json(await sendAll("result", rows, async (r) => template(r.phone, "lph_resultados", [{ type: "header", parameters: [{ type: "document", document: { id: (await upload()).id, filename: "resultados-LPH.pdf" } }] }])));
  } catch (e) { console.error(e); return json({ error: "internal" }, 500); }
}
Deno.serve(handler);
