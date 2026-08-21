import { sql } from "drizzle-orm";
import { index, integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const listings = sqliteTable(
  "listings",
  {
    id: text("id").primaryKey(),
    sourceUrl: text("source_url").notNull(),
    sourceGroup: text("source_group").notNull().default(""),
    rawText: text("raw_text").notNull(),
    title: text("title").notNull(),
    address: text("address").notNull().default(""),
    city: text("city").notNull().default(""),
    locationQuery: text("location_query").notNull().default(""),
    lat: real("lat"),
    lng: real("lng"),
    geocodeLabel: text("geocode_label").notNull().default(""),
    geocodeConfidence: integer("geocode_confidence").notNull().default(0),
    rentMonthly: integer("rent_monthly"),
    beds: real("beds"),
    baths: real("baths"),
    sqft: integer("sqft"),
    maxFlatmates: integer("max_flatmates"),
    currentOccupants: integer("current_occupants"),
    partiallyOccupied: integer("partially_occupied", { mode: "boolean" })
      .notNull()
      .default(false),
    availableDate: text("available_date").notNull().default(""),
    leaseTerm: text("lease_term").notNull().default(""),
    utilities: text("utilities").notNull().default(""),
    parking: text("parking").notNull().default(""),
    pets: text("pets").notNull().default(""),
    furnished: text("furnished").notNull().default(""),
    contact: text("contact").notNull().default(""),
    statusNote: text("status_note").notNull().default(""),
    notes: text("notes").notNull().default(""),
    confidence: integer("confidence").notNull().default(0),
    status: text("status").notNull().default("needs_review"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    index("listings_status_idx").on(table.status),
    index("listings_created_at_idx").on(table.createdAt),
  ]
);

export const listingPhotos = sqliteTable(
  "listing_photos",
  {
    id: text("id").primaryKey(),
    listingId: text("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    objectKey: text("object_key").notNull(),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull().default(0),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    index("listing_photos_listing_id_idx").on(table.listingId),
    index("listing_photos_created_at_idx").on(table.createdAt),
  ]
);
