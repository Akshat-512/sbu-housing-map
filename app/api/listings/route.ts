import { desc, eq } from "drizzle-orm";
import { ensureListingSchema, getDb, getPhotosBucket } from "../../../db";
import { listingPhotos, listings } from "../../../db/schema";
import { normalizeDraft } from "../../../lib/extract";
import type { Listing, ListingPhoto } from "../../../lib/types";

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unexpected error";
}

function photoToClient(photo: typeof listingPhotos.$inferSelect): ListingPhoto {
  return {
    id: photo.id,
    listingId: photo.listingId,
    objectKey: photo.objectKey,
    filename: photo.filename,
    contentType: photo.contentType,
    size: photo.size,
    url: `/api/listing-photos?id=${encodeURIComponent(photo.id)}`,
    createdAt: photo.createdAt,
  };
}

async function listingsWithPhotos(rows: Array<typeof listings.$inferSelect>) {
  const db = getDb();
  const photos = await db
    .select()
    .from(listingPhotos)
    .orderBy(desc(listingPhotos.createdAt));
  const byListing = new Map<string, ListingPhoto[]>();

  for (const photo of photos) {
    const mapped = photoToClient(photo);
    const current = byListing.get(mapped.listingId) ?? [];
    current.push(mapped);
    byListing.set(mapped.listingId, current);
  }

  return rows.map((row) => ({
    ...row,
    photos: byListing.get(row.id) ?? [],
  })) satisfies Listing[];
}

export async function GET() {
  try {
    await ensureListingSchema();
    const db = getDb();
    const rows = await db
      .select()
      .from(listings)
      .orderBy(desc(listings.updatedAt), desc(listings.createdAt));

    return Response.json({ listings: await listingsWithPhotos(rows) });
  } catch (error) {
    return Response.json({ error: errorMessage(error) }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const payload = await request.json();
    const draft = normalizeDraft(payload);
    const hasContent = [payload.title, payload.locationQuery, payload.address, payload.rawText]
      .some((value) => typeof value === "string" && value.trim());

    if (!hasContent) {
      return Response.json(
        { error: "Add at least a title or location before saving." },
        { status: 400 }
      );
    }

    await ensureListingSchema();
    const db = getDb();
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const [row] = await db
      .insert(listings)
      .values({ id, ...draft, createdAt: now, updatedAt: now })
      .returning();

    return Response.json({ listing: { ...row, photos: [] } satisfies Listing }, { status: 201 });
  } catch (error) {
    return Response.json({ error: errorMessage(error) }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const url = new URL(request.url);
    const id = url.searchParams.get("id");
    if (!id) {
      return Response.json({ error: "id is required" }, { status: 400 });
    }

    const payload = await request.json();
    const draft = normalizeDraft(payload);

    await ensureListingSchema();
    const db = getDb();
    const [row] = await db
      .update(listings)
      .set({ ...draft, updatedAt: new Date().toISOString() })
      .where(eq(listings.id, id))
      .returning();

    if (!row) {
      return Response.json({ error: "listing not found" }, { status: 404 });
    }

    return Response.json({ listing: (await listingsWithPhotos([row]))[0] });
  } catch (error) {
    return Response.json({ error: errorMessage(error) }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const url = new URL(request.url);
    const id = url.searchParams.get("id");
    if (!id) {
      return Response.json({ error: "id is required" }, { status: 400 });
    }

    await ensureListingSchema();
    const db = getDb();
    const photos = await db
      .select()
      .from(listingPhotos)
      .where(eq(listingPhotos.listingId, id));
    try {
      const bucket = getPhotosBucket();
      await Promise.all(photos.map((photo) => bucket.delete(photo.objectKey)));
    } catch {
      // Keep delete usable even when R2 is not configured locally.
    }
    await db.delete(listingPhotos).where(eq(listingPhotos.listingId, id));
    await db.delete(listings).where(eq(listings.id, id));
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json({ error: errorMessage(error) }, { status: 500 });
  }
}
