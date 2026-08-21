export type ListingStatus = "active" | "needs_review" | "saved" | "archived";

export type Listing = {
  id: string;
  sourceUrl: string;
  sourceGroup: string;
  rawText: string;
  title: string;
  address: string;
  city: string;
  locationQuery: string;
  lat: number | null;
  lng: number | null;
  geocodeLabel: string;
  geocodeConfidence: number;
  rentMonthly: number | null;
  beds: number | null;
  baths: number | null;
  sqft: number | null;
  maxFlatmates: number | null;
  currentOccupants: number | null;
  partiallyOccupied: boolean;
  availableDate: string;
  leaseTerm: string;
  utilities: string;
  parking: string;
  pets: string;
  furnished: string;
  contact: string;
  statusNote: string;
  notes: string;
  confidence: number;
  status: ListingStatus;
  photos: ListingPhoto[];
  createdAt: string;
  updatedAt: string;
};

export type ListingDraft = Omit<Listing, "id" | "photos" | "createdAt" | "updatedAt">;

export type ListingPhoto = {
  id: string;
  listingId: string;
  objectKey: string;
  filename: string;
  contentType: string;
  size: number;
  url: string;
  createdAt: string;
};

export type GeocodeCandidate = {
  label: string;
  lat: number;
  lng: number;
  confidence: number;
  provider: "census" | "nominatim" | "photon" | "local";
};

export type GeocodeResponse = {
  candidates: GeocodeCandidate[];
  provider: "census" | "nominatim" | "photon" | "local";
  status?: string;
  query: string;
  geocodeQuery: string;
  reason?: string;
};

export type ExtractionResult = {
  listing: ListingDraft;
  extractionMode: "openai" | "openrouter" | "heuristic";
  warnings: string[];
  debug?: {
    provider: "openai" | "openrouter" | "heuristic";
    model?: string;
    rawOutput?: string;
    parsedOutput?: unknown;
    fallbackReason?: string;
  };
};
