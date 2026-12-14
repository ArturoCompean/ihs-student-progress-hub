import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Private storage for original provider files. They are kept forever (history is never overwritten).
 * Production: Supabase Storage, private bucket `provider-reports`, accessed only from the server with the
 * service-role key. Development: a local folder outside `public/`, so files are never served statically.
 */
const BUCKET = "provider-reports";

function supabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? { url: url.replace(/\/$/, ""), key } : null;
}

function localPath(p: string) {
  const root = path.resolve(process.env.LOCAL_STORAGE_DIR ?? ".data/storage");
  const full = path.resolve(root, BUCKET, p);
  if (!full.startsWith(root + path.sep)) throw new Error("invalid storage path");
  return full;
}

/** Safe object path: provider/yyyy-mm-dd/<uuid>.<ext>. The original name is stored in the database only. */
export function reportObjectPath(provider: string, reportDate: string, id: string, ext: "xlsx" | "xls" | "csv") {
  return `${provider.toLowerCase()}/${reportDate}/${id}.${ext}`;
}

export async function putReportFile(objectPath: string, data: Uint8Array, contentType: string) {
  const sb = supabase();
  if (sb) {
    const res = await fetch(`${sb.url}/storage/v1/object/${BUCKET}/${objectPath}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${sb.key}`, "Content-Type": contentType, "x-upsert": "false" },
      body: Buffer.from(data),
    });
    if (!res.ok) throw new Error(`storage upload failed: ${res.status}`);
    return;
  }
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_LOCAL_AUTH !== "true") {
    throw new Error("Supabase Storage is not configured (SUPABASE_SERVICE_ROLE_KEY)");
  }
  const full = localPath(objectPath);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, data, { flag: "wx" }); // never overwrite
}

export async function getReportFile(objectPath: string): Promise<Uint8Array | null> {
  const sb = supabase();
  if (sb) {
    const res = await fetch(`${sb.url}/storage/v1/object/${BUCKET}/${objectPath}`, { headers: { Authorization: `Bearer ${sb.key}` } });
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  }
  try {
    return new Uint8Array(await readFile(localPath(objectPath)));
  } catch {
    return null;
  }
}
