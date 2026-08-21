import { heuristicExtract, normalizeDraft } from "../../../lib/extract";
import type { ListingDraft } from "../../../lib/types";

type ExtractionDebug = NonNullable<
  Awaited<ReturnType<typeof heuristicExtract>>["debug"]
>;

const extractionSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "title",
    "address",
    "city",
    "locationQuery",
    "rentMonthly",
    "beds",
    "baths",
    "sqft",
    "maxFlatmates",
    "currentOccupants",
    "partiallyOccupied",
    "availableDate",
    "leaseTerm",
    "utilities",
    "parking",
    "pets",
    "furnished",
    "contact",
    "notes",
    "confidence",
    "warnings",
  ],
  properties: {
    title: { type: "string" },
    address: { type: "string" },
    city: { type: "string" },
    locationQuery: { type: "string" },
    rentMonthly: { type: ["integer", "null"] },
    beds: { type: ["number", "null"] },
    baths: { type: ["number", "null"] },
    sqft: { type: ["integer", "null"] },
    maxFlatmates: { type: ["integer", "null"] },
    currentOccupants: { type: ["integer", "null"] },
    partiallyOccupied: { type: "boolean" },
    availableDate: { type: "string" },
    leaseTerm: { type: "string" },
    utilities: { type: "string" },
    parking: { type: "string" },
    pets: { type: "string" },
    furnished: { type: "string" },
    contact: { type: "string" },
    notes: { type: "string" },
    confidence: { type: "integer", minimum: 0, maximum: 100 },
    warnings: {
      type: "array",
      items: { type: "string" },
    },
  },
};

const extractionInstructions =
  "Extract Stony Brook off-campus housing listing facts from Facebook post text. Use empty strings or null when unknown. Location priority is critical: if the post body contains an explicit street/address line such as 'Woodchuck Lane, Setauket, NY 11733', set address to that exact line, city to the town from that line, and locationQuery to that exact address. Do not replace an explicit address with title parentheses, nearby landmarks, Stony Brook University, hospitals, malls, LIRR, or phrases like 'near SBU'. Use title parenthetical locations only when no body address or street line exists. Return only data matching the schema.";

class ModelOutputParseError extends Error {
  constructor(
    message: string,
    readonly provider: "openai" | "openrouter",
    readonly model: string,
    readonly rawOutput: string
  ) {
    super(message);
    this.name = "ModelOutputParseError";
  }
}

function readOutputText(data: Record<string, unknown>) {
  if (typeof data.output_text === "string") return data.output_text;
  const output = Array.isArray(data.output) ? data.output : [];
  for (const item of output) {
    if (!item || typeof item !== "object") continue;
    const content = Array.isArray((item as { content?: unknown }).content)
      ? (item as { content: unknown[] }).content
      : [];
    for (const piece of content) {
      if (!piece || typeof piece !== "object") continue;
      const candidate = piece as { text?: unknown; type?: unknown };
      if (typeof candidate.text === "string") return candidate.text;
    }
  }
  return "";
}

function parseModelJson(
  text: string,
  provider: "openai" | "openrouter",
  model: string
) {
  const trimmed = text.trim();
  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");
  try {
    return JSON.parse(withoutFence) as Partial<ListingDraft> & { warnings?: string[] };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "JSON parse failed";
    throw new ModelOutputParseError(
      `Model returned invalid JSON: ${detail}`,
      provider,
      model,
      text
    );
  }
}

async function openAiExtract(input: {
  sourceUrl: string;
  sourceGroup: string;
  postText: string;
}) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  const model = process.env.OPENAI_MODEL || "gpt-4.1-mini";

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      store: false,
      input: [
        {
          role: "system",
          content: [
            {
              type: "input_text",
              text: extractionInstructions,
            },
          ],
        },
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: `Facebook group: ${input.sourceGroup || "unknown"}\nFacebook URL: ${input.sourceUrl}\n\nPost:\n${input.postText}`,
            },
          ],
        },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "housing_listing_extraction",
          strict: true,
          schema: extractionSchema,
        },
      },
    }),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`OpenAI extraction failed: ${detail.slice(0, 500)}`);
  }

  const data = (await response.json()) as Record<string, unknown>;
  const text = readOutputText(data);
  if (!text) throw new Error("OpenAI extraction returned no text output.");
  const result = parseModelJson(text, "openai", model);
  return {
    result,
    debug: {
      provider: "openai",
      model,
      rawOutput: text,
      parsedOutput: result,
    } satisfies ExtractionDebug,
  };
}

async function openRouterExtract(input: {
  sourceUrl: string;
  sourceGroup: string;
  postText: string;
}) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return null;
  const model = process.env.OPENROUTER_MODEL || "google/gemini-2.5-flash";

  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      "HTTP-Referer": "http://localhost:3000",
      "X-Title": "SBU Housing Map",
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "system",
          content: extractionInstructions,
        },
        {
          role: "user",
          content: `Facebook group: ${input.sourceGroup || "unknown"}\nFacebook URL: ${input.sourceUrl}\n\nPost:\n${input.postText}`,
        },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "housing_listing_extraction",
          strict: true,
          schema: extractionSchema,
        },
      },
    }),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`OpenRouter extraction failed: ${detail.slice(0, 500)}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: unknown } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  const text =
    typeof content === "string" ? content : JSON.stringify(content ?? "");
  if (!text) throw new Error("OpenRouter extraction returned no message content.");
  const result = parseModelJson(text, "openrouter", model);
  return {
    result,
    debug: {
      provider: "openrouter",
      model,
      rawOutput: text,
      parsedOutput: result,
    } satisfies ExtractionDebug,
  };
}

async function llmExtract(input: {
  sourceUrl: string;
  sourceGroup: string;
  postText: string;
}) {
  const provider = (process.env.EXTRACTION_PROVIDER || "auto").toLowerCase();

  if (provider === "openrouter") {
    const extraction = await openRouterExtract(input);
    return extraction
      ? { result: extraction.result, debug: extraction.debug, mode: "openrouter" as const }
      : null;
  }

  if (provider === "openai") {
    const extraction = await openAiExtract(input);
    return extraction
      ? { result: extraction.result, debug: extraction.debug, mode: "openai" as const }
      : null;
  }

  const openRouterExtraction = await openRouterExtract(input);
  if (openRouterExtraction) {
    return {
      result: openRouterExtraction.result,
      debug: openRouterExtraction.debug,
      mode: "openrouter" as const,
    };
  }

  const openAiExtraction = await openAiExtract(input);
  if (openAiExtraction) {
    return {
      result: openAiExtraction.result,
      debug: openAiExtraction.debug,
      mode: "openai" as const,
    };
  }

  return null;
}

export async function POST(request: Request) {
  const payload = (await request.json()) as {
    sourceUrl?: string;
    sourceGroup?: string;
    postText?: string;
  };
  const postText = payload.postText?.trim() ?? "";
  const sourceUrl = payload.sourceUrl?.trim() ?? "";
  const sourceGroup = payload.sourceGroup?.trim() ?? "";

  if (!postText) {
    return Response.json({ error: "postText is required" }, { status: 400 });
  }

  try {
    const llmResult = await llmExtract({ sourceUrl, sourceGroup, postText });
    if (llmResult) {
      const warnings = Array.isArray(llmResult.result.warnings)
        ? llmResult.result.warnings
        : [];
      const listing = normalizeDraft({
        ...llmResult.result,
        sourceUrl,
        sourceGroup,
        rawText: postText,
        geocodeConfidence: 0,
        status: "needs_review",
      });
      return Response.json({
        listing,
        extractionMode: llmResult.mode,
        warnings,
        debug: llmResult.debug,
      });
    }
  } catch (error) {
    const fallback = heuristicExtract({ sourceUrl, sourceGroup, postText });
    const debug =
      error instanceof ModelOutputParseError
        ? {
            provider: error.provider,
            model: error.model,
            rawOutput: error.rawOutput,
            fallbackReason: error.message,
            parsedOutput: fallback.debug?.parsedOutput,
          }
        : {
            provider: "heuristic" as const,
            fallbackReason:
              error instanceof Error ? error.message : "LLM extraction failed.",
            parsedOutput: fallback.debug?.parsedOutput,
          };
    return Response.json({
      ...fallback,
      warnings: [
        ...fallback.warnings,
        error instanceof Error ? error.message : "OpenAI extraction failed.",
      ],
      debug,
    });
  }

  return Response.json(heuristicExtract({ sourceUrl, sourceGroup, postText }));
}
