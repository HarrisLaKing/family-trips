// Hands out short-lived links to one private video. The trip link is the key: clip_for() in the database decides who may see or add it.
// Never logs the link or the video name.
import { createClient } from "npm:@supabase/supabase-js@2";
const H = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Cache-Control": "no-store" };
const say = (status: number, body: unknown) => Response.json(body, { status, headers: H });
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: H });
  if (req.method !== "POST") return say(405, { message: "Bad request." });
  let b; try { b = await req.json(); } catch { return say(400, { message: "Bad request." }); }
  if (typeof b?.token !== "string" || b.token.length > 100 || typeof b?.item !== "string" || b.item.length > 64) return say(400, { message: "Bad request." });
  const write = b.add === true, { data: name, error } = await db.rpc("clip_for", { p_token: b.token, p_item_key: b.item, p_write: write });
  if (error) return error.code === "22023" ? say(400, { message: error.message }) : say(503, { message: "Try again." });
  if (!name) return say(404, { message: "No video here." });
  const files = db.storage.from("clips");
  if (write) { const { data, error } = await files.createSignedUploadUrl(name); return data ? say(200, { url: data.signedUrl }) : /exist|duplicate/i.test(error?.message ?? "") ? say(200, { done: true }) : say(503, { message: "Try again." }); }
  const { data, error: gone } = await files.createSignedUrl(name, 3600); return data ? say(200, { url: data.signedUrl }) : /not.?found/i.test(gone?.message ?? "") ? say(404, { message: "Still uploading." }) : say(503, { message: "Try again." });
});
