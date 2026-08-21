import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";

type R2ObjectBodyLike = {
  body: ReadableStream;
  httpMetadata?: { contentType?: string };
  writeHttpMetadata(headers: Headers): void;
};

type R2BucketLike = {
  put(
    key: string,
    value: ArrayBuffer | Blob | ReadableStream | string,
    options?: { httpMetadata?: { contentType?: string } }
  ): Promise<unknown>;
  get(key: string): Promise<R2ObjectBodyLike | null>;
  delete(key: string): Promise<void>;
};

type EnvWithPhotos = {
  PHOTOS?: R2BucketLike;
};

export function getD1() {
  if (!env.DB) {
    throw new Error(
      "Cloudflare D1 binding `DB` is unavailable. Set the `d1` field in .openai/hosting.json to `DB` or let your control plane inject the real binding values before using the database."
    );
  }

  return env.DB;
}

export function getPhotosBucket() {
  const bucket = (env as unknown as EnvWithPhotos).PHOTOS;
  if (!bucket) {
    throw new Error(
      "Cloudflare R2 binding `PHOTOS` is unavailable on this deployment. The local `.openai/hosting.json` already declares `r2: \"PHOTOS\"`; enable R2/Object Storage for the Cloudflare account and redeploy so bucket `bucket1` can be bound as `PHOTOS`."
    );
  }

  return bucket;
}

export function getDb() {
  return drizzle(getD1(), { schema });
}

export async function ensureListingSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS listings (
      id TEXT PRIMARY KEY,
      source_url TEXT NOT NULL,
      source_group TEXT NOT NULL DEFAULT '',
      raw_text TEXT NOT NULL,
      title TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      location_query TEXT NOT NULL DEFAULT '',
      lat REAL,
      lng REAL,
      geocode_label TEXT NOT NULL DEFAULT '',
      geocode_confidence INTEGER NOT NULL DEFAULT 0,
      rent_monthly INTEGER,
      beds REAL,
      baths REAL,
      sqft INTEGER,
      max_flatmates INTEGER,
      current_occupants INTEGER,
      partially_occupied INTEGER NOT NULL DEFAULT 0,
      available_date TEXT NOT NULL DEFAULT '',
      lease_term TEXT NOT NULL DEFAULT '',
      utilities TEXT NOT NULL DEFAULT '',
      parking TEXT NOT NULL DEFAULT '',
      pets TEXT NOT NULL DEFAULT '',
      furnished TEXT NOT NULL DEFAULT '',
      contact TEXT NOT NULL DEFAULT '',
      status_note TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      confidence INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'needs_review',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS listings_status_idx ON listings (status)"),
    d1.prepare(
      "CREATE INDEX IF NOT EXISTS listings_created_at_idx ON listings (created_at)"
    ),
    d1.prepare(`CREATE TABLE IF NOT EXISTS listing_photos (
      id TEXT PRIMARY KEY,
      listing_id TEXT NOT NULL,
      object_key TEXT NOT NULL,
      filename TEXT NOT NULL,
      content_type TEXT NOT NULL,
      size INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (listing_id) REFERENCES listings(id) ON DELETE CASCADE
    )`),
    d1.prepare(
      "CREATE INDEX IF NOT EXISTS listing_photos_listing_id_idx ON listing_photos (listing_id)"
    ),
    d1.prepare(
      "CREATE INDEX IF NOT EXISTS listing_photos_created_at_idx ON listing_photos (created_at)"
    ),
  ]);

  const tableInfo = await d1.prepare("PRAGMA table_info(listings)").all<{ name: string }>();
  const columns = tableInfo.results ?? [];
  if (!columns.some((column) => column.name === "status_note")) {
    await d1
      .prepare("ALTER TABLE listings ADD COLUMN status_note TEXT NOT NULL DEFAULT ''")
      .run();
  }
}
