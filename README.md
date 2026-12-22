# SBU Housing Map

A private Stony Brook-area housing tracker for collecting Facebook posts and
manual property leads on an interactive map.

## Preview

![Desktop map with seven listings near Stony Brook, a selected room, and a Facebook post ready to import](docs/screenshots/desktop.png)

| Browse the map | Review a listing | Import a Facebook post |
| --- | --- | --- |
| ![Mobile map zooming between a studio and a room near campus](docs/screenshots/mobile-map.gif) | ![Mobile listing details with rent, room counts, and directions to SBU](docs/screenshots/mobile-details.png) | ![Mobile import form with a sample housing post ready for extraction](docs/screenshots/mobile-import.png) |

The previews use fictional listings. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

## What It Does

- Add properties manually or paste a Facebook post URL, group name, and post text.
- Extract rent, beds, baths, occupancy, availability, utilities, and notes.
- Inspect provider/model/raw-output extraction debug when a model response looks wrong.
- Geocode with free providers: US Census first, OpenStreetMap Nominatim second,
  Photon third, then local town fallback.
- Display listings on a Leaflet/OpenStreetMap map with zoom, pan, and markers.
- Upload property photos and show them below listing details.
- Review map candidates before saving a listing.
- Filter properties by nearby areas such as Setauket, Lake Grove, Selden,
  Centereach, and Port Jefferson.

## Local Setup

Use Node.js `>=22.13.0`.

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## Environment

Create `.env.local` from `.env.example` and fill only the keys you want to use.

```bash
OPENROUTER_API_KEY=
OPENROUTER_MODEL=google/gemini-2.5-flash
EXTRACTION_PROVIDER=auto

OPENAI_API_KEY=
OPENAI_MODEL=gpt-4.1-mini
```

`EXTRACTION_PROVIDER=auto` prefers OpenRouter when `OPENROUTER_API_KEY` is set,
then OpenAI when `OPENAI_API_KEY` is set, then falls back to local heuristics.
Use `openrouter` or `openai` to force one provider.

Do not put API keys into browser code. `OPENROUTER_API_KEY`,
and `OPENAI_API_KEY` are server-side only.

Geocoding does not require an API key. The app uses the US Census Geocoder for
numbered US addresses, OpenStreetMap Nominatim for street/town/landmark queries,
and Photon for extra road-level coverage. The local fallback only knows nearby
towns and should be treated as low confidence.

## Commands

```bash
npm run lint
npm run build
npm run db:generate
```

## Important Files

- `app/housing-map-app.tsx`: main interface
- `app/api/extract/route.ts`: OpenRouter/OpenAI/heuristic extraction
- `app/api/geocode/route.ts`: Census/Nominatim/Photon geocoding with local fallback
- `app/api/listings/route.ts`: listing CRUD
- `db/schema.ts`: D1 listing schema
- `drizzle/0000_windy_blizzard.sql`: generated migration
