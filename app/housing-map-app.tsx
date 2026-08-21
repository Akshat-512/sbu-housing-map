"use client";

import {
  AlertTriangle,
  Copy,
  ExternalLink,
  Filter,
  Home,
  ImagePlus,
  Loader2,
  MapPin,
  MapPinned,
  Plus,
  Route,
  Save,
  Search,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type {
  LatLngBoundsExpression,
  Map as LeafletMap,
  Marker as LeafletMarker,
} from "leaflet";
import { blankDraft } from "../lib/extract";
import { sampleListings, stonyBrookCenter } from "../lib/sample-data";
import type {
  ExtractionResult,
  GeocodeCandidate,
  GeocodeResponse,
  Listing,
  ListingDraft,
  ListingPhoto,
} from "../lib/types";

const locationFilters = [
  { label: "All areas", value: "all" },
  { label: "South Setauket", value: "South Setauket" },
  { label: "East Setauket", value: "East Setauket" },
  { label: "Setauket", value: "Setauket" },
  { label: "Stony Brook", value: "Stony Brook" },
  { label: "Lake Grove", value: "Lake Grove" },
  { label: "Selden", value: "Selden" },
  { label: "Centereach", value: "Centereach" },
  { label: "Port Jefferson", value: "Port Jefferson" },
  { label: "Port Jefferson Station", value: "Port Jefferson Station" },
  { label: "Coram", value: "Coram" },
  { label: "Ronkonkoma", value: "Ronkonkoma" },
  { label: "Smithtown", value: "Smithtown" },
  { label: "Other / unknown", value: "unknown" },
];

type LocationFilter = (typeof locationFilters)[number]["value"];

const locationAreaValues = locationFilters
  .map((item) => item.value)
  .filter((value) => value !== "all" && value !== "unknown");
const locationAreaValuesBySpecificity = [...locationAreaValues].sort(
  (a, b) => b.length - a.length
);

function currency(value: number | null) {
  if (!value) return "Unknown";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);
}

function fieldNumber(value: number | null) {
  return value === null || Number.isNaN(value) ? "" : String(value);
}

function normalizedText(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function inferLocationArea(listing: Pick<Listing, "address" | "city" | "geocodeLabel" | "locationQuery">) {
  const primaryHaystack = normalizedText(
    [listing.city, listing.address, listing.geocodeLabel]
      .filter(Boolean)
      .join(" ")
  );
  const haystack = normalizedText(
    [primaryHaystack, listing.locationQuery].filter(Boolean).join(" ")
  );

  if (!haystack) return "unknown";
  if (/\bsouth setauket\b/.test(primaryHaystack || haystack)) return "South Setauket";
  if (/\beast setauket\b|\bsetauket east setauket\b/.test(primaryHaystack || haystack)) {
    return "East Setauket";
  }

  const primaryMatch = locationAreaValuesBySpecificity.find((area) =>
    primaryHaystack.includes(normalizedText(area))
  );
  if (primaryMatch) return primaryMatch;

  return (
    locationAreaValuesBySpecificity.find((area) =>
      haystack.includes(normalizedText(area))
    ) ?? "unknown"
  );
}

function canSaveDraft(draft: ListingDraft) {
  return Boolean(
    draft.title.trim() ||
      draft.locationQuery.trim() ||
      draft.address.trim() ||
      draft.rawText.trim()
  );
}

function draftToLocalListing(draft: ListingDraft): Listing {
  const now = new Date().toISOString();
  return {
    id: `local-${crypto.randomUUID()}`,
    ...draft,
    photos: [],
    createdAt: now,
    updatedAt: now,
  };
}

function listingToDraft(listing: Listing): ListingDraft {
  const { id, photos, createdAt, updatedAt, ...draft } = listing;
  void id;
  void photos;
  void createdAt;
  void updatedAt;
  return draft;
}

function coordinatesText(location: { lat: number; lng: number }) {
  return `${location.lat.toFixed(6)}, ${location.lng.toFixed(6)}`;
}

function stonyBrookDirectionsUrl(location: { lat: number; lng: number }) {
  const origin = `${location.lat},${location.lng}`;
  const destination = `${stonyBrookCenter.lat},${stonyBrookCenter.lng}`;
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}&travelmode=driving`;
}

function externalUrl(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function scrollMobileTo(id: string) {
  if (typeof window === "undefined" || window.innerWidth >= 1024) return;
  window.setTimeout(() => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, 0);
}

function hasCoordinates<T extends { lat: number | null; lng: number | null }>(
  listing: T
): listing is T & { lat: number; lng: number } {
  return typeof listing.lat === "number" && typeof listing.lng === "number";
}

function LocationActions({ location }: { location: { lat: number; lng: number } }) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "selected">("idle");
  const coordinateInputRef = useRef<HTMLInputElement | null>(null);
  const coordinateText = coordinatesText(location);

  function copyCoordinates() {
    coordinateInputRef.current?.focus();
    coordinateInputRef.current?.select();
    const copied = document.execCommand("copy");

    if (copied) {
      setCopyState("copied");
      window.setTimeout(() => setCopyState("idle"), 1600);
      return;
    }

    if (!navigator.clipboard?.writeText) {
      setCopyState("selected");
      window.setTimeout(() => setCopyState("idle"), 1600);
      return;
    }

    navigator.clipboard
      .writeText(coordinateText)
      .then(() => setCopyState("copied"))
      .catch(() => setCopyState("selected"))
      .finally(() => window.setTimeout(() => setCopyState("idle"), 1600));
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        ref={coordinateInputRef}
        aria-label="Coordinates"
        readOnly
        className="h-9 w-full rounded-md border border-zinc-300 bg-zinc-50 px-2 font-mono text-xs text-zinc-700 outline-none focus:border-emerald-600 min-[420px]:w-44"
        value={coordinateText}
        onFocus={(event) => event.currentTarget.select()}
      />
      <a
        className="inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-md border border-zinc-300 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50 min-[420px]:flex-none"
        href={stonyBrookDirectionsUrl(location)}
        target="_blank"
        rel="noreferrer"
      >
        <Route aria-hidden="true" className="size-4" />
        Route to SBU
      </a>
      <button
        type="button"
        className="inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-md border border-zinc-300 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50 min-[420px]:flex-none"
        onClick={copyCoordinates}
      >
        <Copy aria-hidden="true" className="size-4" />
        {copyState === "copied" ? "Copied" : copyState === "selected" ? "Selected" : "Copy coords"}
      </button>
    </div>
  );
}

function EditableTextField({
  label,
  value,
  onCommit,
  className = "",
  inputClassName = "",
  multiline = false,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => void;
  className?: string;
  inputClassName?: string;
  multiline?: boolean;
}) {
  function commit(nextValue: string) {
    if (nextValue !== value) onCommit(nextValue);
  }

  const baseClassName =
    "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 outline-none shadow-sm transition hover:border-zinc-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100";

  if (multiline) {
    return (
      <label className={`block ${className}`}>
        <span className="text-xs font-medium text-zinc-500">{label}</span>
        <textarea
          key={value}
          aria-label={label}
          className={`${baseClassName} mt-2 min-h-24 resize-y text-sm leading-6 text-zinc-700 ${inputClassName}`}
          defaultValue={value}
          onBlur={(event) => commit(event.currentTarget.value)}
        />
      </label>
    );
  }

  return (
    <label className={`block ${className}`}>
      <span className="text-xs font-medium text-zinc-500">{label}</span>
      <input
        key={value}
        aria-label={label}
        className={`${baseClassName} mt-2 text-sm text-zinc-800 ${inputClassName}`}
        defaultValue={value}
        onBlur={(event) => commit(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.currentTarget.blur();
          }
        }}
      />
    </label>
  );
}

function EditableLinkField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => void;
}) {
  function commit(nextValue: string) {
    if (nextValue !== value) onCommit(nextValue);
  }

  const href = externalUrl(value);

  return (
    <label className="block">
      <span className="text-xs font-medium text-zinc-500">{label}</span>
      <span className="relative mt-2 block">
        <input
          key={value}
          aria-label={label}
          className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 pr-12 text-sm text-zinc-800 shadow-sm outline-none transition hover:border-zinc-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
          defaultValue={value}
          inputMode="url"
          onBlur={(event) => commit(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.currentTarget.blur();
            }
          }}
        />
        {href ? (
          <a
            aria-label={`Open ${label}`}
            className="absolute right-1.5 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-emerald-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            href={href}
            target="_blank"
            rel="noreferrer"
            title="Open link"
          >
            <ExternalLink aria-hidden="true" className="size-4" />
          </a>
        ) : null}
      </span>
    </label>
  );
}

function EditableTitleField({
  value,
  onCommit,
}: {
  value: string;
  onCommit: (value: string) => void;
}) {
  function commit(nextValue: string) {
    if (nextValue !== value) onCommit(nextValue);
  }

  return (
    <label className="block">
      <span className="text-xs font-medium text-zinc-500">Title</span>
      <textarea
        key={value}
        aria-label="Title"
        className="mt-2 min-h-14 w-full resize-y rounded-md border border-zinc-300 bg-white px-3 py-2 text-lg font-semibold leading-6 text-zinc-950 shadow-sm outline-none transition hover:border-zinc-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
        defaultValue={value}
        onBlur={(event) => commit(event.currentTarget.value)}
      />
    </label>
  );
}

function EditableNumberField({
  label,
  value,
  onCommit,
  inputMode = "decimal",
}: {
  label: string;
  value: number | null;
  onCommit: (value: number | null) => void;
  inputMode?: "numeric" | "decimal";
}) {
  function commit(rawValue: string) {
    const trimmed = rawValue.trim();
    if (!trimmed) {
      if (value !== null) onCommit(null);
      return;
    }

    const next = Number(trimmed);
    if (!Number.isFinite(next)) {
      return;
    }

    if (next !== value) onCommit(next);
  }

  return (
    <label className="block rounded-lg border border-zinc-200 bg-zinc-50 p-3">
      <span className="text-xs font-medium text-zinc-500">{label}</span>
      <input
        key={fieldNumber(value)}
        aria-label={label}
        className="mt-2 h-9 w-full rounded-md border border-zinc-300 bg-white px-2 text-sm font-semibold text-zinc-950 shadow-sm outline-none transition hover:border-zinc-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
        inputMode={inputMode}
        defaultValue={fieldNumber(value)}
        onBlur={(event) => commit(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.currentTarget.blur();
          }
        }}
      />
    </label>
  );
}

function EditableSelectField({
  label,
  value,
  options,
  onCommit,
}: {
  label: string;
  value: string;
  options: string[];
  onCommit: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="text-xs font-medium text-zinc-500">{label}</span>
      <select
        aria-label={label}
        className="mt-2 h-10 w-full rounded-md border border-zinc-300 bg-white px-3 text-sm text-zinc-800 shadow-sm outline-none transition hover:border-zinc-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
        value={value || "unknown"}
        onChange={(event) =>
          onCommit(event.target.value === "unknown" ? "" : event.target.value)
        }
      >
        <option value="unknown">Other / unknown</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}

function LeafletMapPanel({
  listings,
  selected,
  preview,
  onSelect,
}: {
  listings: Listing[];
  selected: Listing | null;
  preview: ListingDraft | null;
  onSelect: (id: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markersRef = useRef<LeafletMarker[]>([]);

  useEffect(() => {
    let cancelled = false;

    async function syncMap() {
      if (!containerRef.current) return;
      const L = await import("leaflet");
      if (cancelled || !containerRef.current) return;

      if (!mapRef.current) {
        mapRef.current = L.map(containerRef.current, {
          center: [stonyBrookCenter.lat, stonyBrookCenter.lng],
          zoom: 12,
          zoomControl: true,
          scrollWheelZoom: true,
        });
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        }).addTo(mapRef.current);
        setTimeout(() => mapRef.current?.invalidateSize(), 0);
      }

      markersRef.current.forEach((marker) => marker.remove());
      const mappedListings = listings.filter(hasCoordinates);
      markersRef.current = mappedListings.map((listing) => {
        const active = selected?.id === listing.id;
        const icon = L.divIcon({
          className: "",
          html: `<span class="sbu-map-marker ${active ? "is-active" : ""}" aria-hidden="true"></span>`,
          iconSize: [28, 28],
          iconAnchor: [14, 28],
        });
        const marker = L.marker([listing.lat, listing.lng], {
          icon,
          title: listing.title,
        }).addTo(mapRef.current as LeafletMap);
        marker.on("click", () => onSelect(listing.id));
        return marker;
      });

      if (preview && hasCoordinates(preview)) {
        const icon = L.divIcon({
          className: "",
          html: '<span class="sbu-map-marker is-preview" aria-hidden="true"></span>',
          iconSize: [32, 32],
          iconAnchor: [16, 32],
        });
        const marker = L.marker([preview.lat, preview.lng], {
          icon,
          title: preview.title || preview.geocodeLabel || preview.locationQuery || "Draft listing",
          zIndexOffset: 1000,
        }).addTo(mapRef.current as LeafletMap);
        markersRef.current.push(marker);
      }

      if (preview && hasCoordinates(preview)) {
        mapRef.current.setView([preview.lat, preview.lng], Math.max(mapRef.current.getZoom(), 15), {
          animate: true,
        });
      } else if (selected && hasCoordinates(selected)) {
        mapRef.current.setView([selected.lat, selected.lng], Math.max(mapRef.current.getZoom(), 14), {
          animate: true,
        });
      } else if (mappedListings.length > 1) {
        const bounds = mappedListings.map((listing) => [
          listing.lat,
          listing.lng,
        ]) as LatLngBoundsExpression;
        mapRef.current.fitBounds(bounds, { padding: [48, 48], maxZoom: 14 });
      } else if (mappedListings[0]) {
        mapRef.current.setView([mappedListings[0].lat, mappedListings[0].lng], 13);
      } else {
        mapRef.current.setView([stonyBrookCenter.lat, stonyBrookCenter.lng], 12);
      }
    }

    syncMap();
    return () => {
      cancelled = true;
    };
  }, [listings, onSelect, preview, selected]);

  return (
    <div className="absolute inset-0 bg-zinc-200">
      <div ref={containerRef} data-testid="leaflet-map" className="absolute inset-0 z-10" />
      <div className="pointer-events-none absolute bottom-4 right-4 z-20 rounded-lg border border-white/70 bg-white/95 px-3 py-2 text-xs text-zinc-700 shadow-sm backdrop-blur">
        Map data &copy; OpenStreetMap contributors
      </div>
    </div>
  );
}

function ListingRail({
  listings,
  selectedId,
  locationFilter,
  onLocationFilter,
  onSelect,
}: {
  listings: Listing[];
  selectedId: string | null;
  locationFilter: LocationFilter;
  onLocationFilter: (filter: LocationFilter) => void;
  onSelect: (id: string) => void;
}) {
  return (
    <aside
      id="listings-panel"
      className="order-3 scroll-mt-14 overflow-hidden rounded-lg border border-zinc-200 bg-white lg:order-none lg:flex lg:min-h-0 lg:flex-col lg:rounded-none lg:border-y-0 lg:border-l-0 lg:border-r"
    >
      <div className="border-b border-zinc-200 p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-zinc-700">
          <Filter aria-hidden="true" className="size-4" />
          Listings
        </div>
        <select
          aria-label="Location filter"
          className="mt-3 h-10 w-full rounded-md border border-zinc-300 bg-white px-3 text-sm text-zinc-800 outline-none focus:border-emerald-600"
          value={locationFilter}
          onChange={(event) => onLocationFilter(event.target.value as LocationFilter)}
        >
          {locationFilters.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </div>
      <div className="max-h-[28rem] overflow-y-auto lg:min-h-0 lg:max-h-none lg:flex-1">
        {listings.length === 0 ? (
          <div className="p-5 text-sm text-zinc-500">No listings match this filter.</div>
        ) : (
          listings.map((listing) => (
            <button
              key={listing.id}
              type="button"
              className={`grid w-full gap-3 border-b border-zinc-100 p-4 text-left transition ${
                selectedId === listing.id ? "bg-emerald-50" : "bg-white hover:bg-zinc-50"
              }`}
              onClick={() => onSelect(listing.id)}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-zinc-950">{listing.title}</div>
                  <div className="mt-1 text-xs text-zinc-500">
                    {listing.geocodeLabel || listing.address || listing.city || "Location unknown"}
                  </div>
                </div>
                <span className="shrink-0 rounded-md bg-zinc-100 px-2 py-1 text-xs font-medium text-zinc-600">
                  {inferLocationArea(listing) === "unknown" ? "Other" : inferLocationArea(listing)}
                </span>
              </div>
              <div className="flex flex-wrap gap-2 text-xs text-zinc-600">
                <span>{currency(listing.rentMonthly)}</span>
                <span>{listing.beds ?? "?"} bed</span>
                <span>{listing.baths ?? "?"} bath</span>
                <span>{listing.partiallyOccupied ? "Partially occupied" : "Open"}</span>
                {listing.photos.length ? <span>{listing.photos.length} photos</span> : null}
              </div>
            </button>
          ))
        )}
      </div>
    </aside>
  );
}

function PhotoGallery({
  listing,
  uploadingPhoto,
  onPhotoUpload,
  onPhotoDelete,
}: {
  listing: Listing;
  uploadingPhoto: boolean;
  onPhotoUpload: (file: File) => void;
  onPhotoDelete: (photoId: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold text-zinc-900">Photos</div>
          <div className="text-xs text-zinc-500">
            {listing.photos.length ? `${listing.photos.length} uploaded` : "No photos yet"}
          </div>
        </div>
        <button
          type="button"
          className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-zinc-300 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:text-zinc-400"
          disabled={uploadingPhoto}
          onClick={() => inputRef.current?.click()}
        >
          {uploadingPhoto ? (
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          ) : (
            <ImagePlus aria-hidden="true" className="size-4" />
          )}
          Upload
        </button>
        <input
          ref={inputRef}
          className="hidden"
          type="file"
          accept="image/*"
          multiple
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            files.forEach(onPhotoUpload);
            event.currentTarget.value = "";
          }}
        />
      </div>
      {listing.photos.length ? (
        <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2 sm:grid-cols-3">
          {listing.photos.map((photo) => (
            <div key={photo.id} className="group relative overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100">
              <img
                src={photo.url}
                alt={photo.filename}
                className="aspect-[4/3] w-full object-cover"
                loading="lazy"
              />
              <button
                type="button"
                className="absolute right-2 top-2 inline-flex h-8 items-center justify-center gap-1 rounded-md bg-white/95 px-2 text-xs font-medium text-red-700 shadow-sm hover:bg-red-50"
                onClick={() => onPhotoDelete(photo.id)}
              >
                <Trash2 aria-hidden="true" className="size-3.5" />
                Remove
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function DetailPanel({
  listing,
  onUpdate,
  onDelete,
  onPhotoUpload,
  onPhotoDelete,
  uploadingPhoto,
}: {
  listing: Listing | null;
  onUpdate: (patch: Partial<ListingDraft>, options?: { geocode?: boolean }) => void;
  onDelete: () => void;
  onPhotoUpload: (file: File) => void;
  onPhotoDelete: (photoId: string) => void;
  uploadingPhoto: boolean;
}) {
  if (!listing) {
    return (
      <section id="details-panel" className="scroll-mt-14 border-t border-zinc-200 bg-white p-4 sm:p-5 lg:min-h-0 lg:overflow-y-auto">
        <div className="flex items-center gap-2 text-sm font-semibold text-zinc-700">
          <Home aria-hidden="true" className="size-4" />
          Select a listing
        </div>
      </section>
    );
  }

  const inferredArea = inferLocationArea(listing);

  return (
    <section id="details-panel" className="scroll-mt-14 border-t border-zinc-200 bg-white lg:min-h-0 lg:overflow-y-auto">
      <div className="space-y-5 p-4 sm:p-5">
        <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0 space-y-3">
            <EditableTitleField
              value={listing.title}
              onCommit={(value) => onUpdate({ title: value })}
            />
            <EditableLinkField
              label="Property link"
              value={listing.sourceUrl}
              onCommit={(value) => onUpdate({ sourceUrl: value })}
            />
            <div className="grid gap-3 2xl:grid-cols-[minmax(0,1fr)_14rem]">
              <EditableTextField
                label="Location query"
                value={listing.locationQuery || listing.address || listing.geocodeLabel}
                onCommit={(value) => onUpdate({ locationQuery: value }, { geocode: true })}
                inputClassName="text-sm text-zinc-700"
              />
              <EditableSelectField
                label="Area"
                value={listing.city || inferredArea}
                options={locationAreaValues}
                onCommit={(value) => onUpdate({ city: value })}
              />
            </div>
            {hasCoordinates(listing) ? <LocationActions location={listing} /> : null}
          </div>
          <div className="flex flex-wrap items-start gap-2 2xl:justify-end">
            {listing.sourceUrl ? (
              <a
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md border border-zinc-300 bg-white px-3 text-sm font-medium text-zinc-800 hover:bg-zinc-50 min-[420px]:w-auto"
                href={externalUrl(listing.sourceUrl)}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink aria-hidden="true" className="size-4" />
                Open link
              </a>
            ) : null}
            <button
              type="button"
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 text-sm font-medium text-red-700 hover:bg-red-100 min-[420px]:w-auto"
              onClick={onDelete}
            >
              <Trash2 aria-hidden="true" className="size-4" />
              Remove
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6">
          <EditableNumberField
            label="Rent"
            value={listing.rentMonthly}
            onCommit={(value) => onUpdate({ rentMonthly: value })}
            inputMode="numeric"
          />
          <EditableNumberField
            label="Beds"
            value={listing.beds}
            onCommit={(value) => onUpdate({ beds: value })}
          />
          <EditableNumberField
            label="Baths"
            value={listing.baths}
            onCommit={(value) => onUpdate({ baths: value })}
          />
          <EditableNumberField
            label="Sqft"
            value={listing.sqft}
            onCommit={(value) => onUpdate({ sqft: value })}
            inputMode="numeric"
          />
          <EditableNumberField
            label="Occupied"
            value={listing.currentOccupants}
            onCommit={(value) => onUpdate({ currentOccupants: value })}
            inputMode="numeric"
          />
          <EditableNumberField
            label="Capacity"
            value={listing.maxFlatmates}
            onCommit={(value) => onUpdate({ maxFlatmates: value })}
            inputMode="numeric"
          />
        </div>

        <div className="grid gap-4 2xl:grid-cols-[14rem_1fr]">
          <label className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-sm font-medium text-zinc-800">
            <input
              type="checkbox"
              className="size-4 rounded border-zinc-300 text-emerald-700"
              checked={listing.partiallyOccupied}
              onChange={(event) => onUpdate({ partiallyOccupied: event.target.checked })}
            />
            Partially occupied
          </label>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <EditableTextField
              label="Available"
              value={listing.availableDate}
              onCommit={(value) => onUpdate({ availableDate: value })}
            />
            <EditableTextField
              label="Utilities"
              value={listing.utilities}
              onCommit={(value) => onUpdate({ utilities: value })}
            />
            <EditableTextField
              label="Parking"
              value={listing.parking}
              onCommit={(value) => onUpdate({ parking: value })}
            />
            <EditableTextField
              label="Pets"
              value={listing.pets}
              onCommit={(value) => onUpdate({ pets: value })}
            />
            <EditableTextField
              label="Furnished"
              value={listing.furnished}
              onCommit={(value) => onUpdate({ furnished: value })}
            />
            <EditableTextField
              label="Lease"
              value={listing.leaseTerm}
              onCommit={(value) => onUpdate({ leaseTerm: value })}
            />
            <EditableTextField
              label="Contact"
              value={listing.contact}
              onCommit={(value) => onUpdate({ contact: value })}
            />
          </div>
        </div>
        <EditableTextField
          label="Status"
          value={listing.statusNote}
          onCommit={(value) => onUpdate({ statusNote: value })}
          inputClassName="min-h-20"
          multiline
        />
        <EditableTextField
          label="Notes"
          value={listing.notes}
          onCommit={(value) => onUpdate({ notes: value })}
          multiline
        />
        <PhotoGallery
          listing={listing}
          uploadingPhoto={uploadingPhoto}
          onPhotoUpload={onPhotoUpload}
          onPhotoDelete={onPhotoDelete}
        />
        {listing.rawText ? (
          <details className="rounded-lg border border-zinc-200 bg-white p-3 text-sm text-zinc-700">
            <summary className="cursor-pointer font-medium text-zinc-950">Original post text</summary>
            <p className="mt-3 whitespace-pre-wrap leading-6">{listing.rawText}</p>
          </details>
        ) : null}
      </div>
    </section>
  );
}

function ImportPanel({
  mode,
  draft,
  candidates,
  geocodeDebug,
  warnings,
  extractionMode,
  extractionDebug,
  busy,
  saving,
  onDraft,
  onMode,
  onExtract,
  onGeocode,
  onCandidate,
  onSave,
}: {
  mode: "manual" | "facebook";
  draft: ListingDraft;
  candidates: GeocodeCandidate[];
  geocodeDebug: GeocodeResponse | null;
  warnings: string[];
  extractionMode: string;
  extractionDebug: ExtractionResult["debug"] | null;
  busy: boolean;
  saving: boolean;
  onDraft: (patch: Partial<ListingDraft>) => void;
  onMode: (mode: "manual" | "facebook") => void;
  onExtract: () => void;
  onGeocode: () => void;
  onCandidate: (candidate: GeocodeCandidate) => void;
  onSave: () => void;
}) {
  const debugText = extractionDebug
    ? JSON.stringify(extractionDebug, null, 2)
    : "";

  return (
    <aside
      id="add-panel"
      className="order-2 scroll-mt-14 overflow-hidden rounded-lg border border-zinc-200 bg-white lg:order-none lg:flex lg:min-h-0 lg:flex-col lg:rounded-none lg:border-y-0 lg:border-r-0 lg:border-l"
    >
      <div className="border-b border-zinc-200 p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-zinc-700">
          <Plus aria-hidden="true" className="size-4" />
          Add property
        </div>
        <div className="mt-3 grid grid-cols-2 gap-1 rounded-lg bg-zinc-100 p-1">
          {[
            { label: "Manual", value: "manual" as const },
            { label: "Facebook", value: "facebook" as const },
          ].map((item) => (
            <button
              key={item.value}
              type="button"
              className={`h-9 rounded-md text-xs font-medium ${
                mode === item.value
                  ? "bg-white text-zinc-950 shadow-sm"
                  : "text-zinc-600 hover:bg-white/70"
              }`}
              onClick={() => onMode(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-4 p-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
        {mode === "facebook" ? (
          <>
            <label className="block text-sm font-medium text-zinc-800">
              Facebook URL
              <input
                aria-label="Facebook URL"
                className="mt-2 h-10 w-full rounded-md border border-zinc-300 px-3 text-sm outline-none focus:border-emerald-600"
                inputMode="url"
                value={draft.sourceUrl}
                onChange={(event) => onDraft({ sourceUrl: event.target.value })}
                placeholder="https://facebook.com/groups/..."
              />
            </label>
            <label className="block text-sm font-medium text-zinc-800">
              Group
              <input
                aria-label="Group"
                className="mt-2 h-10 w-full rounded-md border border-zinc-300 px-3 text-sm outline-none focus:border-emerald-600"
                value={draft.sourceGroup}
                onChange={(event) => onDraft({ sourceGroup: event.target.value })}
                placeholder="SBU Housing"
              />
            </label>
            <label className="block text-sm font-medium text-zinc-800">
              Post text
              <textarea
                aria-label="Post text"
                className="mt-2 min-h-36 w-full resize-y rounded-md border border-zinc-300 p-3 text-sm leading-6 outline-none focus:border-emerald-600"
                value={draft.rawText}
                onChange={(event) => onDraft({ rawText: event.target.value })}
                placeholder="Paste the Facebook post text here"
              />
            </label>
            <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
              <button
                type="button"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-zinc-950 px-3 text-sm font-medium text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:bg-zinc-400"
                onClick={onExtract}
                disabled={busy || !draft.rawText.trim()}
              >
                {busy ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <Search aria-hidden="true" className="size-4" />}
                Extract
              </button>
              <button
                type="button"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-zinc-300 bg-white px-3 text-sm font-medium text-zinc-800 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:text-zinc-400"
                onClick={onGeocode}
                disabled={busy || !(draft.locationQuery || draft.address)}
              >
                <MapPinned aria-hidden="true" className="size-4" />
                Locate
              </button>
            </div>
          </>
        ) : (
          <>
            <label className="block text-sm font-medium text-zinc-800">
              Property link
              <input
                aria-label="Property link"
                className="mt-2 h-10 w-full rounded-md border border-zinc-300 px-3 text-sm outline-none focus:border-emerald-600"
                inputMode="url"
                value={draft.sourceUrl}
                onChange={(event) => onDraft({ sourceUrl: event.target.value })}
                placeholder="https://..."
              />
            </label>
            <button
              type="button"
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md border border-zinc-300 bg-white px-3 text-sm font-medium text-zinc-800 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:text-zinc-400"
              onClick={onGeocode}
              disabled={busy || !(draft.locationQuery || draft.address)}
            >
              <MapPinned aria-hidden="true" className="size-4" />
              Locate on map
            </button>
          </>
        )}

        {extractionMode ? (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
            Extracted with {extractionMode}.
          </div>
        ) : null}
        {warnings.length ? (
          <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
            {warnings.map((warning) => (
              <div key={warning} className="flex gap-2 text-sm text-amber-900">
                <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <span>{warning}</span>
              </div>
            ))}
          </div>
        ) : null}
        {extractionDebug ? (
          <details className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-sm text-zinc-700">
            <summary className="cursor-pointer font-medium text-zinc-950">
              Model debug
            </summary>
            <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md bg-zinc-950 p-3 font-mono text-xs leading-5 text-zinc-100">
              {debugText}
            </pre>
          </details>
        ) : null}

        <div className="space-y-3 border-t border-zinc-200 pt-4">
          <label className="block text-sm font-medium text-zinc-800">
            Title
            <input
              aria-label="Title"
              className="mt-2 h-10 w-full rounded-md border border-zinc-300 px-3 text-sm outline-none focus:border-emerald-600"
              value={draft.title}
              onChange={(event) => onDraft({ title: event.target.value })}
            />
          </label>
          <label className="block text-sm font-medium text-zinc-800">
            Location query
            <input
              aria-label="Location query"
              className="mt-2 h-10 w-full rounded-md border border-zinc-300 px-3 text-sm outline-none focus:border-emerald-600"
              value={draft.locationQuery}
              onChange={(event) => onDraft({ locationQuery: event.target.value })}
            />
          </label>
          <label className="block text-sm font-medium text-zinc-800">
            Area
            <select
              aria-label="Area"
              className="mt-2 h-10 w-full rounded-md border border-zinc-300 bg-white px-3 text-sm outline-none focus:border-emerald-600"
              value={draft.city || "unknown"}
              onChange={(event) =>
                onDraft({ city: event.target.value === "unknown" ? "" : event.target.value })
              }
            >
              <option value="unknown">Other / unknown</option>
              {locationAreaValues.map((area) => (
                <option key={area} value={area}>
                  {area}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
            <label className="block text-sm font-medium text-zinc-800">
              Rent
              <input
                aria-label="Rent"
                className="mt-2 h-10 w-full rounded-md border border-zinc-300 px-3 text-sm outline-none focus:border-emerald-600"
                inputMode="numeric"
                value={fieldNumber(draft.rentMonthly)}
                onChange={(event) =>
                  onDraft({
                    rentMonthly: event.target.value ? Number(event.target.value) : null,
                  })
                }
              />
            </label>
            <label className="block text-sm font-medium text-zinc-800">
              Sqft
              <input
                aria-label="Sqft"
                className="mt-2 h-10 w-full rounded-md border border-zinc-300 px-3 text-sm outline-none focus:border-emerald-600"
                inputMode="numeric"
                value={fieldNumber(draft.sqft)}
                onChange={(event) =>
                  onDraft({ sqft: event.target.value ? Number(event.target.value) : null })
                }
              />
            </label>
          </div>
          <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
            <label className="block text-sm font-medium text-zinc-800">
              Beds
              <input
                aria-label="Beds"
                className="mt-2 h-10 w-full rounded-md border border-zinc-300 px-3 text-sm outline-none focus:border-emerald-600"
                inputMode="decimal"
                value={fieldNumber(draft.beds)}
                onChange={(event) =>
                  onDraft({ beds: event.target.value ? Number(event.target.value) : null })
                }
              />
            </label>
            <label className="block text-sm font-medium text-zinc-800">
              Baths
              <input
                aria-label="Baths"
                className="mt-2 h-10 w-full rounded-md border border-zinc-300 px-3 text-sm outline-none focus:border-emerald-600"
                inputMode="decimal"
                value={fieldNumber(draft.baths)}
                onChange={(event) =>
                  onDraft({ baths: event.target.value ? Number(event.target.value) : null })
                }
              />
            </label>
          </div>
          <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
            <label className="block text-sm font-medium text-zinc-800">
              Occupied
              <input
                aria-label="Occupied"
                className="mt-2 h-10 w-full rounded-md border border-zinc-300 px-3 text-sm outline-none focus:border-emerald-600"
                inputMode="numeric"
                value={fieldNumber(draft.currentOccupants)}
                onChange={(event) =>
                  onDraft({
                    currentOccupants: event.target.value ? Number(event.target.value) : null,
                  })
                }
              />
            </label>
            <label className="block text-sm font-medium text-zinc-800">
              Capacity
              <input
                aria-label="Capacity"
                className="mt-2 h-10 w-full rounded-md border border-zinc-300 px-3 text-sm outline-none focus:border-emerald-600"
                inputMode="numeric"
                value={fieldNumber(draft.maxFlatmates)}
                onChange={(event) =>
                  onDraft({
                    maxFlatmates: event.target.value ? Number(event.target.value) : null,
                  })
                }
              />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium text-zinc-800">
            <input
              type="checkbox"
              className="size-4 rounded border-zinc-300 text-emerald-700"
              checked={draft.partiallyOccupied}
              onChange={(event) => onDraft({ partiallyOccupied: event.target.checked })}
            />
            Partially occupied
          </label>
          <label className="block text-sm font-medium text-zinc-800">
            Status
            <textarea
              aria-label="Status"
              className="mt-2 min-h-20 w-full resize-y rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm leading-6 shadow-sm outline-none transition hover:border-zinc-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
              value={draft.statusNote}
              onChange={(event) => onDraft({ statusNote: event.target.value })}
              placeholder="Messaged seller, waiting for reply..."
            />
          </label>
        </div>

        {candidates.length ? (
          <div className="space-y-2 border-t border-zinc-200 pt-4">
            <div className="text-sm font-semibold text-zinc-800">Map candidates</div>
            {geocodeDebug?.provider === "local" && geocodeDebug.reason ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
                {geocodeDebug.reason}
                {geocodeDebug.geocodeQuery ? (
                  <span className="mt-1 block text-amber-800">
                    Query sent: {geocodeDebug.geocodeQuery}
                  </span>
                ) : null}
              </div>
            ) : geocodeDebug?.provider === "census" ||
              geocodeDebug?.provider === "nominatim" ||
              geocodeDebug?.provider === "photon" ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs leading-5 text-emerald-900">
                {geocodeDebug.reason ?? "Free geocoder matched the listing."}
                <span className="mt-1 block text-emerald-800">
                  Query sent: {geocodeDebug.geocodeQuery}
                </span>
              </div>
            ) : null}
            {hasCoordinates(draft) ? (
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                <LocationActions location={draft} />
              </div>
            ) : null}
            {candidates.map((candidate) => (
              <button
                key={`${candidate.label}-${candidate.lat}-${candidate.lng}`}
                type="button"
                className={`w-full rounded-lg border p-3 text-left text-sm hover:bg-zinc-50 ${
                  draft.lat === candidate.lat && draft.lng === candidate.lng
                    ? "border-emerald-500 bg-emerald-50"
                    : "border-zinc-200 bg-white"
                }`}
                onClick={() => onCandidate(candidate)}
              >
                <div className="font-medium text-zinc-950">{candidate.label}</div>
                <div className="mt-1 text-xs text-zinc-500">
                  {candidate.provider} · {candidate.confidence}% location confidence
                </div>
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="sticky bottom-0 border-t border-zinc-200 bg-white p-4 lg:static">
        <button
          type="button"
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-emerald-700 px-3 text-sm font-semibold text-white hover:bg-emerald-600 disabled:cursor-not-allowed disabled:bg-zinc-400"
          onClick={onSave}
          disabled={saving || !canSaveDraft(draft)}
        >
          {saving ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <Save aria-hidden="true" className="size-4" />}
          Save listing
        </button>
      </div>
    </aside>
  );
}

export default function HousingMapApp() {
  const [listings, setListings] = useState<Listing[]>(sampleListings);
  const [selectedId, setSelectedId] = useState<string | null>(sampleListings[0]?.id ?? null);
  const [locationFilter, setLocationFilter] = useState<LocationFilter>("all");
  const [importMode, setImportMode] = useState<"manual" | "facebook">("manual");
  const [draft, setDraft] = useState<ListingDraft>(() => blankDraft());
  const [candidates, setCandidates] = useState<GeocodeCandidate[]>([]);
  const [geocodeDebug, setGeocodeDebug] = useState<GeocodeResponse | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [extractionMode, setExtractionMode] = useState("");
  const [extractionDebug, setExtractionDebug] = useState<ExtractionResult["debug"] | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [notice, setNotice] = useState("");
  const geocodingListingIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    async function loadListings() {
      try {
        const response = await fetch("/api/listings");
        if (!response.ok) throw new Error("Listing database is not ready.");
        const data = (await response.json()) as { listings?: Listing[] };
        if (!cancelled) {
          const nextListings = data.listings ?? [];
          setListings(nextListings);
          setSelectedId(nextListings[0]?.id ?? null);
          setNotice("");
        }
      } catch {
        if (!cancelled) {
          setNotice("Previewing sample data until the local D1 database is available.");
        }
      }
    }
    loadListings();
    return () => {
      cancelled = true;
    };
  }, []);

  const visibleListings = useMemo(
    () =>
      listings.filter((listing) => {
        if (listing.status === "archived") return false;
        const area = inferLocationArea(listing);
        if (locationFilter === "all") return true;
        return area === locationFilter;
      }),
    [locationFilter, listings]
  );

  const selected = visibleListings.find((listing) => listing.id === selectedId) ?? null;
  const draftPreview =
    !selected && hasCoordinates(draft) && (candidates.length > 0 || geocodeDebug) ? draft : null;

  useEffect(() => {
    let cancelled = false;
    const missingCoordinateListings = listings.filter(
      (listing) =>
        !hasCoordinates(listing) &&
        Boolean(listing.locationQuery || listing.address || listing.city) &&
        !geocodingListingIdsRef.current.has(listing.id)
    );

    for (const listing of missingCoordinateListings) {
      geocodingListingIdsRef.current.add(listing.id);
      void (async () => {
        const geocodePatch = await geocodeListing(listing);
        if (cancelled || !geocodePatch.lat || !geocodePatch.lng) return;

        const next = {
          ...listing,
          ...geocodePatch,
          updatedAt: new Date().toISOString(),
        };

        setListings((current) =>
          current.map((item) => (item.id === listing.id ? next : item))
        );

        if (listing.id.startsWith("sample-") || listing.id.startsWith("local-")) return;

        const response = await fetch(`/api/listings?id=${listing.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(listingToDraft(next)),
        });

        if (!response.ok || cancelled) return;
        const data = (await response.json()) as { listing?: Listing };
        if (data.listing) {
          setListings((current) =>
            current.map((item) => (item.id === listing.id ? data.listing! : item))
          );
        }
      })().catch(() => {
        geocodingListingIdsRef.current.delete(listing.id);
      });
    }

    return () => {
      cancelled = true;
    };
  }, [listings]);

  function patchDraft(patch: Partial<ListingDraft>) {
    setDraft((current) => ({ ...current, ...patch }));
  }

  function changeImportMode(mode: "manual" | "facebook") {
    setImportMode(mode);
    setWarnings([]);
    setExtractionMode("");
    setExtractionDebug(null);
    setNotice("");
  }

  function selectListingFromRail(id: string) {
    setSelectedId(id);
    scrollMobileTo("details-panel");
  }

  async function geocodeDraft(nextDraft = draft) {
    const query = nextDraft.locationQuery || nextDraft.address || nextDraft.city;
    if (!query) return [];
    const response = await fetch("/api/geocode", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query }),
    });
    const data = (await response.json()) as GeocodeResponse;
    const nextCandidates = data.candidates ?? [];
    setCandidates(nextCandidates);
    setGeocodeDebug(data);
    if (nextCandidates[0]) {
      const candidate = nextCandidates[0];
      setSelectedId(null);
      patchDraft({
        lat: candidate.lat,
        lng: candidate.lng,
        geocodeLabel: candidate.label,
        geocodeConfidence: candidate.confidence,
      });
    }
    return nextCandidates;
  }

  async function geocodeListing(nextListing: Listing) {
    const query = nextListing.locationQuery || nextListing.address || nextListing.city;
    if (!query) return {};

    const response = await fetch("/api/geocode", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query }),
    });
    const data = (await response.json()) as GeocodeResponse;
    const candidate = data.candidates?.[0];
    if (!candidate) return {};

    return {
      lat: candidate.lat,
      lng: candidate.lng,
      geocodeLabel: candidate.label,
      geocodeConfidence: candidate.confidence,
    } satisfies Partial<ListingDraft>;
  }

  async function geocodeDraftForSave(nextDraft: ListingDraft) {
    if (hasCoordinates(nextDraft)) return nextDraft;

    const query = nextDraft.locationQuery || nextDraft.address || nextDraft.city;
    if (!query) return nextDraft;

    const response = await fetch("/api/geocode", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query }),
    });
    if (!response.ok) return nextDraft;

    const data = (await response.json()) as GeocodeResponse;
    const nextCandidates = data.candidates ?? [];
    setCandidates(nextCandidates);
    setGeocodeDebug(data);

    const candidate = nextCandidates[0];
    if (!candidate) return nextDraft;

    const geocodedDraft = {
      ...nextDraft,
      lat: candidate.lat,
      lng: candidate.lng,
      geocodeLabel: candidate.label,
      geocodeConfidence: candidate.confidence,
    };
    setDraft(geocodedDraft);
    return geocodedDraft;
  }

  async function extractPost() {
    setBusy(true);
    setWarnings([]);
    setExtractionMode("");
    setExtractionDebug(null);
    setNotice("");
    try {
      const response = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceUrl: draft.sourceUrl,
          sourceGroup: draft.sourceGroup,
          postText: draft.rawText,
        }),
      });
      if (!response.ok) throw new Error("Extraction failed.");
      const data = (await response.json()) as ExtractionResult;
      setDraft(data.listing);
      setWarnings(data.warnings ?? []);
      setExtractionMode(data.extractionMode);
      setExtractionDebug(data.debug ?? null);
      await geocodeDraft(data.listing);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Extraction failed.");
    } finally {
      setBusy(false);
    }
  }

  async function saveDraft() {
    setSaving(true);
    setNotice("");
    let draftToSave = draft;
    try {
      draftToSave = await geocodeDraftForSave(draft);
      const response = await fetch("/api/listings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draftToSave),
      });
      if (!response.ok) throw new Error("Saved locally because the database is unavailable.");
      const data = (await response.json()) as { listing: Listing };
      setListings((current) => [
        data.listing,
        ...current.filter((item) => !item.id.startsWith("sample-")),
      ]);
      setLocationFilter("all");
      setSelectedId(data.listing.id);
      scrollMobileTo("details-panel");
      setDraft(blankDraft());
      setCandidates([]);
      setGeocodeDebug(null);
      setWarnings([]);
      setExtractionMode("");
      setExtractionDebug(null);
      setNotice("Listing saved.");
    } catch (error) {
      const local = draftToLocalListing(draftToSave);
      setListings((current) => [local, ...current]);
      setLocationFilter("all");
      setSelectedId(local.id);
      scrollMobileTo("details-panel");
      setNotice(error instanceof Error ? error.message : "Saved locally.");
    } finally {
      setSaving(false);
    }
  }

  async function updateSelectedListing(
    patch: Partial<ListingDraft>,
    options: { geocode?: boolean } = {}
  ) {
    if (!selected) return;

    const geocodePatch = options.geocode
      ? await geocodeListing({ ...selected, ...patch })
      : {};
    const next = {
      ...selected,
      ...patch,
      ...geocodePatch,
      updatedAt: new Date().toISOString(),
    };

    setListings((current) =>
      current.map((listing) => (listing.id === selected.id ? next : listing))
    );

    if (selected.id.startsWith("sample-") || selected.id.startsWith("local-")) return;

    try {
      const response = await fetch(`/api/listings?id=${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(listingToDraft(next)),
      });
      if (!response.ok) throw new Error("Could not save listing changes.");
      const data = (await response.json()) as { listing?: Listing };
      if (data.listing) {
        setListings((current) =>
          current.map((listing) => (listing.id === selected.id ? data.listing! : listing))
        );
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save listing changes.");
    }
  }

  async function deleteSelected() {
    if (!selected) return;
    const previousListings = listings;
    const previousSelectedId = selected.id;
    const nextListings = listings.filter((listing) => listing.id !== selected.id);
    setListings(nextListings);
    setSelectedId(nextListings[0]?.id ?? null);
    if (selected.id.startsWith("sample-") || selected.id.startsWith("local-")) return;
    try {
      const response = await fetch(`/api/listings?id=${selected.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Could not remove listing.");
      setNotice("Listing removed.");
    } catch (error) {
      setListings(previousListings);
      setSelectedId(previousSelectedId);
      setNotice(error instanceof Error ? error.message : "Could not remove listing.");
    }
  }

  async function uploadListingPhoto(file: File) {
    if (!selected) return;
    if (selected.id.startsWith("sample-") || selected.id.startsWith("local-")) {
      setNotice("Save the listing to the database before uploading photos.");
      return;
    }

    setUploadingPhoto(true);
    setNotice("");
    try {
      const form = new FormData();
      form.append("listingId", selected.id);
      form.append("photo", file);
      const response = await fetch("/api/listing-photos", {
        method: "POST",
        body: form,
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? "Could not upload photo.");
      }
      const data = (await response.json()) as { photo: ListingPhoto };
      setListings((current) =>
        current.map((listing) =>
          listing.id === selected.id
            ? { ...listing, photos: [data.photo, ...listing.photos] }
            : listing
        )
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not upload photo.");
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function deleteListingPhoto(photoId: string) {
    if (!selected) return;
    const previousListings = listings;
    setListings((current) =>
      current.map((listing) =>
        listing.id === selected.id
          ? { ...listing, photos: listing.photos.filter((photo) => photo.id !== photoId) }
          : listing
      )
    );

    try {
      const response = await fetch(`/api/listing-photos?id=${photoId}`, {
        method: "DELETE",
      });
      if (!response.ok) throw new Error("Could not remove photo.");
    } catch (error) {
      setListings(previousListings);
      setNotice(error instanceof Error ? error.message : "Could not remove photo.");
    }
  }

  return (
    <main className="min-h-screen bg-zinc-100 text-zinc-950">
      <header className="flex min-h-14 items-center justify-between border-b border-zinc-200 bg-white px-3 py-2 sm:px-5">
        <div className="flex items-center gap-3">
          <div className="grid size-9 place-items-center rounded-lg bg-zinc-950 text-white sm:size-10">
            <MapPinned aria-hidden="true" className="size-5" />
          </div>
          <div>
            <h1 className="text-base font-semibold sm:text-lg">SBU Housing Map</h1>
            <p className="hidden text-xs text-zinc-500 min-[380px]:block">Flat-hunting map around Stony Brook</p>
          </div>
        </div>
        <div className="hidden items-center gap-3 text-sm text-zinc-600 md:flex">
          <span>{visibleListings.length} shown</span>
          <span>{listings.filter((listing) => listing.status !== "archived").length} properties</span>
        </div>
      </header>

      {notice ? (
        <div className="border-b border-sky-200 bg-sky-50 px-5 py-2 text-sm text-sky-900">
          {notice}
        </div>
      ) : null}

      <nav className="sticky top-0 z-40 grid grid-cols-4 gap-1 border-b border-zinc-200 bg-white/95 p-2 text-xs font-medium text-zinc-700 shadow-sm backdrop-blur lg:hidden">
        <a className="inline-flex h-9 items-center justify-center gap-1 rounded-md bg-zinc-100 px-2" href="#map-panel">
          <MapPinned aria-hidden="true" className="size-3.5" />
          Map
        </a>
        <a className="inline-flex h-9 items-center justify-center gap-1 rounded-md bg-zinc-100 px-2" href="#details-panel">
          <Home aria-hidden="true" className="size-3.5" />
          Details
        </a>
        <a className="inline-flex h-9 items-center justify-center gap-1 rounded-md bg-zinc-100 px-2" href="#add-panel">
          <Plus aria-hidden="true" className="size-3.5" />
          Add
        </a>
        <a className="inline-flex h-9 items-center justify-center gap-1 rounded-md bg-zinc-100 px-2" href="#listings-panel">
          <Filter aria-hidden="true" className="size-3.5" />
          List
        </a>
      </nav>

      <div className="grid min-h-[calc(100vh-4rem)] grid-cols-1 gap-3 p-3 lg:h-[calc(100vh-4rem)] lg:min-h-[760px] lg:grid-cols-[23rem_1fr_25rem] lg:gap-0 lg:p-0">
        <ListingRail
          listings={visibleListings}
          selectedId={selectedId}
          locationFilter={locationFilter}
          onLocationFilter={setLocationFilter}
          onSelect={selectListingFromRail}
        />

        <section
          id="map-panel"
          className="order-1 scroll-mt-14 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-200 lg:order-none lg:grid lg:min-h-0 lg:grid-rows-[minmax(20rem,45%)_minmax(0,1fr)] lg:rounded-none lg:border-0"
        >
          <div className="relative h-[56vh] min-h-[20rem] overflow-hidden lg:h-auto lg:min-h-[24rem]">
            <LeafletMapPanel
              listings={visibleListings}
              selected={selected}
              preview={draftPreview}
              onSelect={setSelectedId}
            />
            <div className="pointer-events-none absolute right-4 top-4 z-20 hidden rounded-lg border border-white/70 bg-white/90 p-3 shadow-sm backdrop-blur sm:block">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
                <MapPin aria-hidden="true" className="size-4 text-emerald-700" />
                Stony Brook area
              </div>
              <div className="mt-1 text-xs text-zinc-600">10-15 mile working radius</div>
            </div>
          </div>
          <DetailPanel
            listing={selected}
            onUpdate={updateSelectedListing}
            onDelete={deleteSelected}
            onPhotoUpload={uploadListingPhoto}
            onPhotoDelete={deleteListingPhoto}
            uploadingPhoto={uploadingPhoto}
          />
        </section>

        <ImportPanel
          mode={importMode}
          draft={draft}
          candidates={candidates}
          geocodeDebug={geocodeDebug}
          warnings={warnings}
          extractionMode={extractionMode}
          extractionDebug={extractionDebug}
          busy={busy}
          saving={saving}
          onDraft={patchDraft}
          onMode={changeImportMode}
          onExtract={extractPost}
          onGeocode={() => geocodeDraft()}
          onCandidate={(candidate) =>
            {
              setSelectedId(null);
              patchDraft({
                lat: candidate.lat,
                lng: candidate.lng,
                geocodeLabel: candidate.label,
                geocodeConfidence: candidate.confidence,
              });
            }
          }
          onSave={saveDraft}
        />
      </div>
    </main>
  );
}
