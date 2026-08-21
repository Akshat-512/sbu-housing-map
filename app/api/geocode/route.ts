import { localGeocodePlaces } from "../../../lib/sample-data";
import type { GeocodeCandidate, GeocodeResponse } from "../../../lib/types";

const stonyBrookViewbox = {
  left: -73.45,
  top: 41.05,
  right: -72.75,
  bottom: 40.65,
};

function localCandidates(query: string): GeocodeCandidate[] {
  const normalized = query.toLowerCase();
  const ranked = localGeocodePlaces
    .map((place) => {
      const placeTokens = place.label.toLowerCase().split(/[\s,-]+/).filter(Boolean);
      const score = placeTokens.reduce(
        (sum, token) => sum + (normalized.includes(token) ? 1 : 0),
        0
      );
      return { ...place, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  return ranked.map((place, index) => ({
    label: place.label,
    lat: place.lat,
    lng: place.lng,
    confidence: Math.max(35, 64 - index * 12 + place.score * 4),
    provider: "local" as const,
  }));
}

function localResponse(query: string, reason: string, status?: string) {
  return {
    candidates: localCandidates(query),
    provider: "local" as const,
    query,
    geocodeQuery: query,
    reason,
    status,
  } satisfies GeocodeResponse;
}

function withNewYorkContext(query: string) {
  if (/\bNY\b|\bNew York\b|\b\d{5}(?:-\d{4})?\b/i.test(query)) return query;
  return `${query}, Suffolk County, NY`;
}

function normalizeStreetQuery(query: string) {
  return query
    .replace(/\bLn\.?\b/gi, "Lane")
    .replace(/\bRd\.?\b/gi, "Road")
    .replace(/\bAve\.?\b/gi, "Avenue")
    .replace(/\bOldtown\s+(Road|Rd)\b/i, "Old Town $1")
    .replace(/\bStonybrook\b/i, "Stony Brook")
    .replace(/\bPort\s+Jeff\b/i, "Port Jefferson");
}

function hasLikelyHouseNumber(query: string) {
  return /^\s*\d{1,6}\s+\S+/.test(query);
}

function queryTokens(query: string) {
  const stopWords = new Set([
    "new",
    "york",
    "suffolk",
    "county",
    "ny",
    "usa",
    "united",
    "states",
    "road",
    "lane",
    "street",
    "avenue",
    "drive",
    "court",
    "place",
    "setauket",
    "brookhaven",
  ]);

  return normalizeStreetQuery(query)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 2 && !/^\d+$/.test(token) && !stopWords.has(token));
}

async function censusGeocode(query: string): Promise<GeocodeResponse | null> {
  if (!hasLikelyHouseNumber(query)) return null;

  const geocodeQuery = withNewYorkContext(query);
  const url = new URL(
    "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress"
  );
  url.searchParams.set("address", geocodeQuery);
  url.searchParams.set("benchmark", "Public_AR_Current");
  url.searchParams.set("format", "json");

  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      Referer: "http://localhost:3000",
    },
  });
  if (!response.ok) {
    return {
      candidates: [],
      provider: "local",
      query,
      geocodeQuery,
      status: `HTTP_${response.status}`,
      reason: `Census geocoder HTTP error ${response.status}.`,
    };
  }

  const data = (await response.json()) as {
    result?: {
      addressMatches?: Array<{
        matchedAddress?: string;
        coordinates?: { x?: number; y?: number };
      }>;
    };
  };

  const candidates =
    data.result?.addressMatches
      ?.slice(0, 5)
      .map((match, index) => ({
        label: match.matchedAddress ?? geocodeQuery,
        lat: Number(match.coordinates?.y),
        lng: Number(match.coordinates?.x),
        confidence: Math.max(72, 94 - index * 6),
        provider: "census" as const,
      }))
      .filter((candidate) => Number.isFinite(candidate.lat) && Number.isFinite(candidate.lng)) ??
    [];

  if (!candidates.length) return null;

  return {
    candidates,
    provider: "census",
    query,
    geocodeQuery,
    status: "OK",
    reason: "Census geocoder matched this as a US address.",
  };
}

async function nominatimGeocode(query: string): Promise<GeocodeResponse | null> {
  const geocodeQuery = withNewYorkContext(normalizeStreetQuery(query));
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("q", geocodeQuery);
  url.searchParams.set("countrycodes", "us");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", "5");
  url.searchParams.set(
    "viewbox",
    `${stonyBrookViewbox.left},${stonyBrookViewbox.top},${stonyBrookViewbox.right},${stonyBrookViewbox.bottom}`
  );
  url.searchParams.set("bounded", "1");

  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      Referer: "http://localhost:3000",
      "User-Agent": "sbu-housing-map/0.1 (local private housing search)",
    },
  });
  if (!response.ok) {
    return {
      candidates: [],
      provider: "local",
      query,
      geocodeQuery,
      status: `HTTP_${response.status}`,
      reason: `Nominatim HTTP error ${response.status}.`,
    };
  }

  const data = (await response.json()) as Array<{
    display_name?: string;
    lat?: string;
    lon?: string;
    importance?: number;
    type?: string;
    class?: string;
  }>;

  const candidates = data
    .slice(0, 5)
    .map((result, index) => {
      const classBonus =
        result.class === "highway" || result.type === "residential"
          ? 4
          : result.class === "place"
            ? -8
            : 0;
      const confidence = Math.round(
        Math.max(42, Math.min(86, 62 + (result.importance ?? 0.2) * 20 + classBonus - index * 5))
      );

      return {
        label: result.display_name ?? geocodeQuery,
        lat: Number(result.lat),
        lng: Number(result.lon),
        confidence,
        provider: "nominatim" as const,
      };
    })
    .filter((candidate) => Number.isFinite(candidate.lat) && Number.isFinite(candidate.lng));

  if (!candidates.length) return null;

  return {
    candidates,
    provider: "nominatim",
    query,
    geocodeQuery,
    status: "OK",
    reason:
      "OpenStreetMap Nominatim supplied these candidates. Street-only matches are approximate unless the post includes a house number.",
  };
}

async function photonGeocode(query: string): Promise<GeocodeResponse | null> {
  const geocodeQuery = withNewYorkContext(normalizeStreetQuery(query));
  const tokens = queryTokens(geocodeQuery);
  const url = new URL("https://photon.komoot.io/api/");
  url.searchParams.set("q", geocodeQuery);
  url.searchParams.set("lat", "40.9124");
  url.searchParams.set("lon", "-73.1234");
  url.searchParams.set("limit", "8");

  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      Referer: "http://localhost:3000",
      "User-Agent": "sbu-housing-map/0.1 (local private housing search)",
    },
  });
  if (!response.ok) {
    return {
      candidates: [],
      provider: "local",
      query,
      geocodeQuery,
      status: `HTTP_${response.status}`,
      reason: `Photon geocoder HTTP error ${response.status}.`,
    };
  }

  const data = (await response.json()) as {
    features?: Array<{
      geometry?: { coordinates?: [number, number] };
      properties?: {
        name?: string;
        street?: string;
        city?: string;
        state?: string;
        country?: string;
        postcode?: string;
      };
    }>;
  };

  const candidates =
    data.features
      ?.map((feature, index) => {
        const props = feature.properties ?? {};
        const labelParts = [
          props.name,
          props.street && props.street !== props.name ? props.street : null,
          props.city,
          props.state,
          props.postcode,
          props.country,
        ].filter(Boolean);
        const label = labelParts.join(", ");
        const haystack = label.toLowerCase();
        const tokenMatches = tokens.filter((token) => haystack.includes(token)).length;

        return {
          label,
          lat: Number(feature.geometry?.coordinates?.[1]),
          lng: Number(feature.geometry?.coordinates?.[0]),
          confidence: Math.max(48, Math.min(82, 76 + tokenMatches * 4 - index * 6)),
          provider: "photon" as const,
          tokenMatches,
        };
      })
      .filter(
        (candidate) =>
          Number.isFinite(candidate.lat) &&
          Number.isFinite(candidate.lng) &&
          candidate.tokenMatches >= Math.min(1, tokens.length)
      )
      .slice(0, 5)
      .map((candidate) => ({
        label: candidate.label,
        lat: candidate.lat,
        lng: candidate.lng,
        confidence: candidate.confidence,
        provider: candidate.provider,
      })) ?? [];

  if (!candidates.length) return null;

  return {
    candidates,
    provider: "photon",
    query,
    geocodeQuery,
    status: "OK",
    reason:
      "Photon supplied these free geocoding candidates. Road-level matches are approximate unless the post includes a house number.",
  };
}

export async function POST(request: Request) {
  const payload = (await request.json()) as { query?: string };
  const query = payload.query?.trim() ?? "";

  if (!query) {
    return Response.json(localResponse("Stony Brook University, NY", "No query supplied."));
  }

  const censusResult = await censusGeocode(query);
  if (censusResult?.candidates.length) {
    return Response.json(censusResult);
  }

  const nominatimResult = await nominatimGeocode(query);
  if (nominatimResult?.candidates.length) {
    return Response.json(nominatimResult);
  }

  const photonResult = await photonGeocode(query);
  if (photonResult?.candidates.length) {
    return Response.json(photonResult);
  }

  const fallbackReasons = [
    censusResult?.reason,
    nominatimResult?.reason,
    photonResult?.reason,
    "No Census, Nominatim, or Photon match was found; showing local town fallback.",
  ].filter(Boolean);

  return Response.json(localResponse(query, fallbackReasons.join(" ")));
}
