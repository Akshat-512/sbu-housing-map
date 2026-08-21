import { desc, eq } from "drizzle-orm";
import { ensureListingSchema, getDb, getPhotosBucket } from "../../../db";
import { listingPhotos, listings } from "../../../db/schema";
import type { ListingPhoto } from "../../../lib/types";

const maxPhotoBytes = 6 * 1024 * 1024;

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

function safeFilename(filename: string) {
  return filename.replace(/[^a-z0-9._-]+/gi, "-").replace(/^-+|-+$/g, "") || "photo";
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const id = url.searchParams.get("id");
    const listingId = url.searchParams.get("listingId");

    await ensureListingSchema();
    const db = getDb();

    if (id) {
      const [photo] = await db
        .select()
        .from(listingPhotos)
        .where(eq(listingPhotos.id, id))
        .limit(1);
      if (!photo) {
        return Response.json({ error: "photo not found" }, { status: 404 });
      }

      const object = await getPhotosBucket().get(photo.objectKey);
      if (!object) {
        return Response.json({ error: "photo file not found" }, { status: 404 });
      }

      const headers = new Headers();
      object.writeHttpMetadata(headers);
      headers.set("Content-Type", photo.contentType || "application/octet-stream");
      headers.set("Cache-Control", "public, max-age=31536000, immutable");
      return new Response(object.body, { headers });
    }

    if (!listingId) {
      return Response.json({ error: "listingId is required" }, { status: 400 });
    }

    const rows = await db
      .select()
      .from(listingPhotos)
      .where(eq(listingPhotos.listingId, listingId))
      .orderBy(desc(listingPhotos.createdAt));

    return Response.json({ photos: rows.map(photoToClient) });
  } catch (error) {
    return Response.json({ error: errorMessage(error) }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const listingId = String(form.get("listingId") ?? "");
    const file = form.get("photo");

    if (!listingId) {
      return Response.json({ error: "listingId is required" }, { status: 400 });
    }
    if (!(file instanceof File)) {
      return Response.json({ error: "photo file is required" }, { status: 400 });
    }
    if (!file.type.startsWith("image/")) {
      return Response.json({ error: "Only image uploads are supported." }, { status: 400 });
    }
    if (file.size > maxPhotoBytes) {
      return Response.json({ error: "Photo must be 6 MB or smaller." }, { status: 400 });
    }

    await ensureListingSchema();
    const db = getDb();
    const [listing] = await db
      .select({ id: listings.id })
      .from(listings)
      .where(eq(listings.id, listingId))
      .limit(1);
    if (!listing) {
      return Response.json({ error: "listing not found" }, { status: 404 });
    }

    const id = crypto.randomUUID();
    const objectKey = `${listingId}/${id}-${safeFilename(file.name)}`;
    await getPhotosBucket().put(objectKey, await file.arrayBuffer(), {
      httpMetadata: { contentType: file.type },
    });

    const [photo] = await db
      .insert(listingPhotos)
      .values({
        id,
        listingId,
        objectKey,
        filename: file.name || "photo",
        contentType: file.type,
        size: file.size,
        createdAt: new Date().toISOString(),
      })
      .returning();

    return Response.json({ photo: photoToClient(photo) }, { status: 201 });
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
    const [photo] = await db
      .select()
      .from(listingPhotos)
      .where(eq(listingPhotos.id, id))
      .limit(1);
    if (!photo) {
      return Response.json({ error: "photo not found" }, { status: 404 });
    }

    await getPhotosBucket().delete(photo.objectKey);
    await db.delete(listingPhotos).where(eq(listingPhotos.id, id));
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json({ error: errorMessage(error) }, { status: 500 });
  }
}
