import type { ExtractionResult, ListingDraft } from "./types";

const textFieldDefaults = {
  sourceGroup: "",
  rawText: "",
  title: "",
  address: "",
  city: "",
  locationQuery: "",
  geocodeLabel: "",
  availableDate: "",
  leaseTerm: "",
  utilities: "",
  parking: "",
  pets: "",
  furnished: "",
  contact: "",
  statusNote: "",
  notes: "",
};

export function blankDraft(sourceUrl = "", rawText = ""): ListingDraft {
  return {
    sourceUrl,
    ...textFieldDefaults,
    rawText,
    lat: null,
    lng: null,
    geocodeConfidence: 0,
    rentMonthly: null,
    beds: null,
    baths: null,
    sqft: null,
    maxFlatmates: null,
    currentOccupants: null,
    partiallyOccupied: false,
    confidence: 0,
    status: "needs_review",
  };
}

function firstNumber(pattern: RegExp, text: string) {
  const match = text.match(pattern);
  if (!match) return null;
  const raw = match[1]?.replace(/,/g, "");
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function firstDecimal(pattern: RegExp, text: string) {
  const match = text.match(pattern);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

const townNames = [
  "Port Jefferson Station",
  "East Setauket",
  "Stony Brook",
  "Setauket",
  "Port Jefferson",
  "Centereach",
  "Lake Grove",
  "Selden",
  "Coram",
  "Ronkonkoma",
  "Smithtown",
];

function findLocation(text: string) {
  const streetSuffix =
    "\\b(?:St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Ln|Lane|Blvd|Boulevard|Ct|Court|Way|Pl|Place)\\b";
  const lines = text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const explicitAddressLine = lines.find((line) => {
    const hasStreet = new RegExp(streetSuffix, "i").test(line);
    const hasTownOrState =
      /\bNY\b|\bNew York\b|\b\d{5}(?:-\d{4})?\b/i.test(line) ||
      townNames.some((town) => new RegExp(`\\b${town.replace(/\s+/g, "\\s+")}\\b`, "i").test(line));
    return hasStreet && hasTownOrState && !/^\$/.test(line);
  });

  if (explicitAddressLine) {
    return { value: explicitAddressLine.replace(/\s+/g, " "), explicit: true };
  }

  const street = text.match(
    new RegExp(
      `\\b(?:\\d{1,5}\\s+)?[A-Z][A-Za-z0-9.'-]*(?:\\s+[A-Z][A-Za-z0-9.'-]*){0,5}\\s+${streetSuffix}`,
      "i"
    )
  );
  const towns = [
    ...townNames,
  ];
  const town = towns.find((candidate) =>
    new RegExp(`\\b${candidate.replace(/\s+/g, "\\s+")}\\b`, "i").test(text)
  );

  if (street && town) return { value: `${street[0]}, ${town}, NY`, explicit: true };
  if (street) return { value: `${street[0]}, near Stony Brook University, NY`, explicit: true };
  if (town) return { value: `${town}, NY`, explicit: false };
  if (/near\s+sbu|stony\s+brook\s+university|campus/i.test(text)) {
    return { value: "Stony Brook University, NY", explicit: false };
  }
  return { value: "", explicit: false };
}

function cityFromLocation(location: string) {
  const parts = location
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length >= 2 && /\bNY\b|\bNew York\b|\b\d{5}\b/i.test(parts[parts.length - 1])) {
    return parts[parts.length - 2];
  }
  return location.replace(/,\s*NY(?:\s+\d{5})?$/i, "");
}

function findAvailableDate(text: string) {
  const match = text.match(
    /\b(?:available|avail|move[-\s]?in|from|starting)\s*(?:on|from|starting)?\s*[:\-]?\s*((?:jan|feb|mar|apr|may|jun|june|jul|july|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}|immediately|asap|now|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/i
  );
  return match?.[1]?.trim() ?? "";
}

function yesNoUnknown(pattern: RegExp, text: string, yesText: string, noText = "No") {
  if (pattern.test(text)) return yesText;
  if (/no\s+pets?\b|pets?\s+not\s+allowed/i.test(text)) return noText;
  return "";
}

export function heuristicExtract(input: {
  sourceUrl?: string;
  sourceGroup?: string;
  postText: string;
}): ExtractionResult {
  const rawText = input.postText.trim();
  const draft = blankDraft(input.sourceUrl?.trim() ?? "", rawText);
  const locationInfo = findLocation(rawText);
  const location = locationInfo.value;
  const rent =
    firstNumber(/\$\s*([\d,]{3,5})(?:\s*\/?\s*(?:mo|month))?/i, rawText) ??
    firstNumber(/\b([\d,]{3,5})\s*(?:per\s+month|\/month|monthly)\b/i, rawText);
  const beds =
    firstDecimal(/\b(\d+(?:\.\d+)?)\s*(?:bed|br|bedroom)s?\b/i, rawText) ??
    firstDecimal(/\b(\d+(?:\.\d+)?)\s*b\s*\/\s*\d/i, rawText);
  const baths =
    firstDecimal(/\b(\d+(?:\.\d+)?)\s*(?:full\s+|half\s+)?(?:bath|ba|bathroom)s?\b/i, rawText) ??
    firstDecimal(/\b\d+\s*b\s*\/\s*(\d+(?:\.\d+)?)\b/i, rawText);
  const sqft = firstNumber(/\b([\d,]{3,5})\s*(?:sq\s*ft|sqft|square\s+feet)\b/i, rawText);
  const maxFlatmates =
    firstNumber(/\bmax(?:imum)?\s*(?:of)?\s*(\d+)\s*(?:people|flatmates|roommates|occupants)\b/i, rawText) ??
    firstNumber(/\bmax(?:imum)?\s*(?:of)?\s*(\d+)\b/i, rawText) ??
    firstNumber(/\blooking\s+for\s+(\d+)\s*(?:people|flatmates|roommates)\b/i, rawText);
  const currentOccupants =
    firstNumber(/\b(\d+)\s*(?:people|flatmates|roommates|occupants)\s*(?:already|currently)\b/i, rawText) ??
    firstNumber(/\bcurrent(?:ly)?\s+(?:house\s+)?(?:has|with|occupied\s+by)\s*(\d+)\b/i, rawText) ??
    firstNumber(/\b(\d+)\s*occupants?\b/i, rawText);

  const titleParts = [
    beds ? `${beds} bed` : /room/i.test(rawText) ? "Room" : "Housing",
    location ? `near ${location.replace(", NY", "")}` : "near Stony Brook",
  ];

  draft.sourceGroup = input.sourceGroup?.trim() ?? "";
  draft.title = titleParts.join(" ");
  draft.address = location;
  draft.city = cityFromLocation(location);
  draft.locationQuery = location
    ? locationInfo.explicit
      ? location
      : `${location} near Stony Brook University`
    : "";
  draft.rentMonthly = rent;
  draft.beds = beds;
  draft.baths = baths;
  draft.sqft = sqft;
  draft.maxFlatmates = maxFlatmates;
  draft.currentOccupants = currentOccupants;
  draft.partiallyOccupied = /already occupied|currently occupied|current(?:ly)?(?:\s+house)?\s+has|roommate|occupants?/i.test(rawText);
  draft.availableDate = findAvailableDate(rawText);
  draft.leaseTerm = /sublet/i.test(rawText) ? "Sublet" : "";
  draft.utilities = /utilities?\s+included|incl(?:uded)?\s+util/i.test(rawText)
    ? "Included"
    : /utilities?\s+(?:extra|separate|not included)/i.test(rawText)
      ? "Extra"
      : "";
  draft.parking = /parking/i.test(rawText) ? "Mentioned" : "";
  draft.pets = yesNoUnknown(/\bpets?\s*(?:ok|allowed|friendly)\b/i, rawText, "Pets allowed", "No pets");
  draft.furnished = /furnished/i.test(rawText) ? "Furnished" : "";
  draft.contact = /dm|message|pm\b|text|call/i.test(rawText) ? "See post" : "";
  draft.confidence = [rent, location, beds, baths, maxFlatmates, currentOccupants].filter(Boolean).length * 13;
  draft.confidence = Math.min(88, Math.max(35, draft.confidence));
  draft.notes = "Extracted with local heuristics. Review before sharing.";

  const warnings = [];
  if (!location) warnings.push("No clear address or town was found.");
  if (!rent) warnings.push("No monthly rent was found.");
  if (!beds && !/room/i.test(rawText)) warnings.push("Bedroom count is unclear.");

  return {
    listing: draft,
    extractionMode: "heuristic",
    warnings,
    debug: {
      provider: "heuristic",
      parsedOutput: {
        location,
        explicitLocation: locationInfo.explicit,
        rent,
        beds,
        baths,
        maxFlatmates,
        currentOccupants,
      },
    },
  };
}

export function normalizeDraft(input: Partial<ListingDraft>): ListingDraft {
  const draft = blankDraft(input.sourceUrl ?? "", input.rawText ?? "");
  return {
    ...draft,
    ...input,
    sourceUrl: input.sourceUrl?.trim() ?? "",
    sourceGroup: input.sourceGroup?.trim() ?? "",
    rawText: input.rawText?.trim() ?? "",
    title: input.title?.trim() || "Untitled housing",
    address: input.address?.trim() ?? "",
    city: input.city?.trim() ?? "",
    locationQuery: input.locationQuery?.trim() ?? "",
    lat: typeof input.lat === "number" ? input.lat : null,
    lng: typeof input.lng === "number" ? input.lng : null,
    geocodeLabel: input.geocodeLabel?.trim() ?? "",
    geocodeConfidence: Number(input.geocodeConfidence ?? 0),
    rentMonthly: input.rentMonthly == null ? null : Number(input.rentMonthly),
    beds: input.beds == null ? null : Number(input.beds),
    baths: input.baths == null ? null : Number(input.baths),
    sqft: input.sqft == null ? null : Number(input.sqft),
    maxFlatmates: input.maxFlatmates == null ? null : Number(input.maxFlatmates),
    currentOccupants:
      input.currentOccupants == null ? null : Number(input.currentOccupants),
    partiallyOccupied: Boolean(input.partiallyOccupied),
    availableDate: input.availableDate?.trim() ?? "",
    leaseTerm: input.leaseTerm?.trim() ?? "",
    utilities: input.utilities?.trim() ?? "",
    parking: input.parking?.trim() ?? "",
    pets: input.pets?.trim() ?? "",
    furnished: input.furnished?.trim() ?? "",
    contact: input.contact?.trim() ?? "",
    statusNote: input.statusNote?.trim() ?? "",
    notes: input.notes?.trim() ?? "",
    confidence: Number(input.confidence ?? 0),
    status: input.status ?? "needs_review",
  };
}
