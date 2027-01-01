// Gibt der App den Zugang zum Ausweichserver. Die Zugangsdaten liegen als Geheimnisse im Supabase-Projekt, nicht im Code.
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "apikey, content-type", "Cache-Control": "no-store" };
Deno.serve((req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const username = Deno.env.get("TURN_USER")?.trim(), credential = Deno.env.get("TURN_PASS")?.trim();
  const host = Deno.env.get("TURN_HOST")?.trim().replace(/^turns?:/, "");
  const hosts = host ? [host] : ["free.expressturn.com:3478", "relay1.expressturn.com:3478"];
  const iceServers = username && credential ? [{ urls: hosts.flatMap((h) => [`turn:${h}?transport=udp`, `turn:${h}?transport=tcp`]), username, credential }] : [];
  return Response.json({ iceServers }, { headers: cors });
});
