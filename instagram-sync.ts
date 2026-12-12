// Supabase Edge Function: instagram-sync
// Copies the association's Instagram photos and videos into Supabase Storage so the website can show
// them directly (no links to Instagram). Run every 30 minutes by the schedule in naes-instagram.sql.
// Secrets: SYNC_SECRET (required). Optional: IG_VERSION (default v26.0), MAX_POSTS (48, max 100),
// MAX_NEW_PER_RUN (6), MAX_VIDEO_MB (25). SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are automatic.
import { createClient } from "npm:@supabase/supabase-js@2";

const env = (k: string) => Deno.env.get(k) ?? "";
const BUCKET = "instagram-media";
const IG = "https://graph.instagram.com";
const MAX_POSTS = Math.min(100, Number(env("MAX_POSTS") || 48));
const MAX_NEW = Number(env("MAX_NEW_PER_RUN") || 6);
const MAX_VIDEO = Number(env("MAX_VIDEO_MB") || 25) * 1024 * 1024;
const MAX_IMAGE = 12 * 1024 * 1024;
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "video/quicktime": "mov" };

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const secret = env("SYNC_SECRET");
  if (!secret || req.headers.get("x-sync-secret") !== secret) return json({ error: "Forbidden" }, 403);

  const sb = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
  const log: string[] = [];

  // 1. Access token (60-day token, refreshed automatically when under 20 days are left)
  const { data: tk } = await sb.from("naes_instagram_token").select("access_token, expires_at").eq("id", 1).maybeSingle();
  if (!tk?.access_token) return json({ error: "No Instagram token saved yet" }, 500);
  let token: string = tk.access_token;
  const exp = tk.expires_at ? new Date(tk.expires_at).getTime() : 0;
  if (!exp || exp - Date.now() < 20 * 864e5) {
    const r = await fetch(`${IG}/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`);
    if (r.ok) {
      const j = await r.json();
      token = j.access_token;
      await sb.from("naes_instagram_token").update({
        access_token: token,
        expires_at: new Date(Date.now() + (j.expires_in || 5184000) * 1000).toISOString(),
        refreshed_at: new Date().toISOString(),
      }).eq("id", 1);
      log.push("token refreshed");
    } else log.push("token refresh skipped (" + r.status + ")");
  }

  // 2. Latest posts
  const fields = "id,caption,media_type,media_url,thumbnail_url,timestamp,children{id,media_type,media_url,thumbnail_url}";
  const ver = env("IG_VERSION") || "v26.0";
  const res = await fetch(`${IG}/${ver}/me/media?fields=${encodeURIComponent(fields)}&limit=${MAX_POSTS}&access_token=${encodeURIComponent(token)}`);
  if (!res.ok) { console.error("Instagram list failed", res.status); return json({ error: "Instagram request failed", status: res.status }, 502); }
  const posts: any[] = (await res.json()).data ?? [];

  // 3. Copy media into storage
  async function save(base: string, url: string, max: number): Promise<string | null> {
    try {
      const r = await fetch(url);
      if (!r.ok) return null;
      const len = Number(r.headers.get("content-length") || 0);
      if (len && len > max) return null;
      const type = (r.headers.get("content-type") || "").split(";")[0];
      const ext = EXT[type];
      if (!ext) return null;
      const buf = new Uint8Array(await r.arrayBuffer());
      if (buf.byteLength > max) return null;
      const path = `${base}.${ext}`;
      const { error } = await sb.storage.from(BUCKET).upload(path, buf, { contentType: type, cacheControl: "31536000", upsert: true });
      return error ? null : path;
    } catch { return null; }
  }
  async function itemFor(base: string, m: any): Promise<any | null> {
    if (m.media_type === "VIDEO") {
      const poster = m.thumbnail_url ? await save(base + "-poster", m.thumbnail_url, MAX_IMAGE) : null;
      const video = m.media_url ? await save(base, m.media_url, MAX_VIDEO) : null;
      if (video) return { type: "video", path: video, poster };
      return poster ? { type: "image", path: poster } : null; // video too large: show its cover picture only
    }
    const img = m.media_url ? await save(base, m.media_url, MAX_IMAGE) : null;
    return img ? { type: "image", path: img } : null;
  }

  const { data: have } = await sb.from("naes_instagram_posts").select("id, caption");
  const known = new Map<string, string | null>((have ?? []).map((r: any) => [r.id, r.caption]));
  let added = 0, backlog = 0, failed = 0;

  for (const p of posts) {
    if (known.has(p.id)) {
      if ((known.get(p.id) ?? "") !== (p.caption ?? "")) await sb.from("naes_instagram_posts").update({ caption: p.caption ?? null }).eq("id", p.id);
      continue;
    }
    if (added >= MAX_NEW) { backlog++; continue; }
    const items: any[] = [];
    const parts = p.media_type === "CAROUSEL_ALBUM" ? (p.children?.data ?? []) : [p];
    for (let i = 0; i < parts.length; i++) {
      const it = await itemFor(`${p.id}/${i}`, parts[i]);
      if (it) items.push(it);
    }
    if (!items.length) { failed++; continue; }
    const { error } = await sb.from("naes_instagram_posts").upsert({
      id: p.id, media_type: p.media_type, caption: p.caption ?? null, posted_at: p.timestamp, items, synced_at: new Date().toISOString(),
    });
    if (error) failed++; else added++;
  }

  // 4. Remove posts that fell out of the latest list (keeps storage small)
  let removed = 0;
  if (posts.length) {
    const live = new Set(posts.map((p: any) => p.id));
    for (const id of known.keys()) {
      if (live.has(id)) continue;
      const { data: files } = await sb.storage.from(BUCKET).list(id, { limit: 200 });
      if (files?.length) await sb.storage.from(BUCKET).remove(files.map((f: any) => `${id}/${f.name}`));
      await sb.from("naes_instagram_posts").delete().eq("id", id);
      removed++;
    }
  }
  log.push(`fetched ${posts.length}, added ${added}, waiting ${backlog}, failed ${failed}, removed ${removed}`);
  return json({ ok: true, log });
});
