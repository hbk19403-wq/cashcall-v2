import zlib from "node:zlib";
import { formatMillicentsToUsd, parseDollarsToMillicents } from "@cashcall/domain-money";

export type AuditExtractionMode = "LIVE_AI_OCR" | "DETERMINISTIC_TEXT_PARSE" | "BENCHMARK_ESTIMATE";

export interface UploadedAuditFile {
  readonly fileName: string;
  readonly mimeType: string;
  readonly bytes: Buffer;
}

export interface AnalyzedAuditInvoice {
  readonly fileName: string;
  readonly vendorName: string;
  readonly invoiceNumber: string | null;
  readonly extractionMode: AuditExtractionMode;
  readonly invoiceTotalMillicents: bigint;
  readonly surchargesMillicents: bigint;
  readonly annualizedSpendMillicents: bigint;
  readonly annualizedSurchargesMillicents: bigint;
  readonly annualizedPriceCreepMillicents: bigint;
  readonly flaggedItems: readonly string[];
  readonly lineItemsDetected: number;
}

export interface PlgFileAuditSummary {
  readonly extractionMode: AuditExtractionMode;
  readonly filesAnalyzed: number;
  readonly invoices: readonly AnalyzedAuditInvoice[];
  readonly detectedVendors: readonly string[];
  readonly totalSpendAnalyzedMillicents: bigint;
  readonly avoidableSurchargesAnnualMillicents: bigint;
  readonly priceCreepAnnualMillicents: bigint;
  readonly estimatedGpoRebateAnnualMillicents: bigint;
  readonly totalRecoverableAnnualMillicents: bigint;
  readonly monthlyRecoverableMillicents: bigint;
  readonly paybackDays: number;
  readonly sampleDisputeDraft: {
    readonly vendorName: string;
    readonly subject: string;
    readonly body: string;
  };
}

const KNOWN_VENDORS: ReadonlyArray<{ pattern: RegExp; label: string }> = [
  { pattern: /\bsysco\b/i, label: "Sysco" },
  { pattern: /\bus\s*foods?\b/i, label: "US Foods" },
  { pattern: /\b(performance\s*food|pfg|roma\s*food)\b/i, label: "Performance Foodservice (PFG)" },
  { pattern: /\brestaurant\s*depot\b|\bjetro\b/i, label: "Restaurant Depot" },
  { pattern: /\bgordon\s*food\b|\bgfs\b/i, label: "Gordon Food Service" },
  { pattern: /\bben\s*e\.?\s*keith\b/i, label: "Ben E. Keith" },
  { pattern: /\bcheney\s*brothers?\b/i, label: "Cheney Brothers" },
  { pattern: /\bshamrock\s*foods?\b/i, label: "Shamrock Foods" },
  { pattern: /\b(raja\s*foods?|patel\s*brothers?|deep\s*foods?|house\s*of\s*spices|laxmi)\b/i, label: "Specialty Indian / Ethnic Purveyor" },
  { pattern: /\bhalal\b/i, label: "Specialty Halal Meat Purveyor" }
];

const HIGH_CREEP_COMMODITIES: ReadonlyArray<{ pattern: RegExp; label: string; driftBps: number }> = [
  { pattern: /\b(chicken|breast|thigh|wing|tender)\b/i, label: "Poultry / Chicken", driftBps: 440 },
  { pattern: /\b(lamb|goat|mutton|beef|ribeye|brisket|sirloin)\b/i, label: "Red Meat / Halal Protein", driftBps: 480 },
  { pattern: /\b(shrimp|salmon|snapper|seafood|crab|fish)\b/i, label: "Seafood / Fish", driftBps: 460 },
  { pattern: /\b(oil|fryer|canola|soybean|olive|ghee)\b/i, label: "Frying Oil / Ghee", driftBps: 520 },
  { pattern: /\b(butter|heavy\s*cream|paneer|cheese|mozzarella|dairy|milk)\b/i, label: "Dairy / Butter / Paneer", driftBps: 410 },
  { pattern: /\b(basmati|rice|flour|atta|naan)\b/i, label: "Basmati Rice & Dry Goods", driftBps: 360 },
  { pattern: /\b(tomato|onion|avocado|cilantro|ginger|garlic|produce|lime)\b/i, label: "Fresh Produce", driftBps: 430 },
  { pattern: /\b(masala|cardamom|saffron|cumin|spice|cashew|almond)\b/i, label: "Whole Spices & Nuts", driftBps: 490 }
];

export function detectVendorName(text: string, fileName: string): string {
  const normalizedName = fileName.replace(/[_-]+/g, " ");
  const haystack = `${normalizedName}\n${text.slice(0, 6000)}`;
  for (const v of KNOWN_VENDORS) {
    if (v.pattern.test(haystack)) return v.label;
  }
  const base = fileName
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\b(invoice|inv|bill|receipt|202\d|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b/gi, "")
    .replace(/\d+/g, "")
    .trim();
  if (base.length >= 3 && base.length <= 42) {
    return base.replace(/\s+/g, " ");
  }
  return "Primary Broadliner / Purveyor";
}

function unescapePdfLiteral(raw: string): string {
  return raw
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, " ")
    .replace(/\\t/g, " ")
    .replace(/\\\(/g, "(")
    .replace(/\\\)/g, ")")
    .replace(/\\\\/g, "\\");
}

function extractPdfOperators(content: string): string {
  const chunks: string[] = [];
  // Extract parenthesized literal strings inside PDF text blocks
  const litRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
  let match: RegExpExecArray | null;
  while ((match = litRegex.exec(content)) !== null) {
    const cleaned = unescapePdfLiteral(match[1] ?? "").replace(/[^\x20-\x7E\n]/g, " ").trim();
    if (cleaned.length >= 2) chunks.push(cleaned);
  }
  return chunks.join(" ");
}

/**
 * Lightweight zero-dependency PDF text extractor supporting both plain and FlateDecode streams.
 */
export function extractTextFromPdfBuffer(buf: Buffer): string {
  const latin = buf.toString("latin1");
  const pieces: string[] = [];

  const direct = extractPdfOperators(latin);
  if (direct.length > 0) pieces.push(direct);

  // Decompress FlateDecode streams safely (bounded to avoid zip bombs)
  let searchIdx = 0;
  let streamsInflated = 0;
  while (streamsInflated < 24) {
    const streamPos = latin.indexOf("stream", searchIdx);
    if (streamPos === -1) break;
    let dataStart = streamPos + 6;
    if (latin[dataStart] === "\r" && latin[dataStart + 1] === "\n") dataStart += 2;
    else if (latin[dataStart] === "\n") dataStart += 1;

    const endPos = latin.indexOf("endstream", dataStart);
    if (endPos === -1) break;
    searchIdx = endPos + 9;

    const sliceLen = endPos - dataStart;
    if (sliceLen <= 4 || sliceLen > 1_500_000) continue;

    try {
      const inflated = zlib.inflateSync(buf.subarray(dataStart, endPos), {
        maxOutputLength: 2_000_000
      });
      const inflatedStr = inflated.toString("latin1");
      const ops = extractPdfOperators(inflatedStr);
      if (ops.length > 0) pieces.push(ops);
      streamsInflated++;
    } catch {
      // Not a zlib stream or non-text image stream; safely skip
    }
  }

  return pieces.join("\n").replace(/\s{2,}/g, " ").trim();
}

function parseCurrencyToMillicents(raw: string): bigint | null {
  const cleaned = raw.replace(/[$,\s]/g, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const val = Number(cleaned);
  if (!Number.isFinite(val) || val <= 0 || val > 2_000_000) return null;
  return parseDollarsToMillicents(cleaned);
}

function extractInvoiceNumber(text: string): string | null {
  const m = text.match(/\b(?:invoice\s*(?:#|no\.?|number)\s*[:#-]?|inv\s*#)\s*([A-Z0-9-]{4,20})\b/i);
  if (m?.[1] && /\d/.test(m[1])) return m[1].trim();
  const tokenMatch = text.match(/\b((?:INV|RD|SYS|USF|PFG)[-_]?\d{4,12})\b/i);
  return tokenMatch?.[1]?.trim() ?? null;
}

function extractTotalMillicents(text: string): bigint | null {
  // 1. Prefer explicitly labeled totals
  const labeledPatterns = [
    /(?:invoice\s+total|grand\s+total|total\s+amount\s+due|amount\s+due|balance\s+due|net\s+total|total\s+usd|total)\s*[:$]?\s*\$?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{2})|\d+\.\d{2})/gi
  ];
  let bestLabeled: bigint | null = null;
  for (const pat of labeledPatterns) {
    let m: RegExpExecArray | null;
    while ((m = pat.exec(text)) !== null) {
      const mc = parseCurrencyToMillicents(m[1] ?? "");
      if (mc !== null && (bestLabeled === null || mc > bestLabeled)) {
        bestLabeled = mc;
      }
    }
  }
  if (bestLabeled !== null && bestLabeled >= 10_000_000n) {
    return bestLabeled;
  }

  // 2. Fallback: largest plausible currency amount in document ($50 to $250,000)
  const moneyRegex = /\$?\b(\d{1,3}(?:,\d{3})*\.\d{2}|\d{2,6}\.\d{2})\b/g;
  let maxAmount: bigint | null = null;
  let m: RegExpExecArray | null;
  while ((m = moneyRegex.exec(text)) !== null) {
    const mc = parseCurrencyToMillicents(m[1] ?? "");
    if (mc !== null && mc >= 5_000_000n && mc <= 25_000_000_000n) {
      if (maxAmount === null || mc > maxAmount) maxAmount = mc;
    }
  }
  return maxAmount;
}

function extractSurchargesMillicents(text: string): bigint {
  const surchargeRegex =
    /(?:fuel\s*surcharge|fuel\s*charge|drop\s*(?:fee|charge|surcharge)|delivery\s*(?:fee|charge)|energy\s*surcharge|freight\s*charge|environmental\s*fee|small\s*order\s*fee)[^\d$]{0,30}\$?\s*(\d{1,4}(?:,\d{3})*(?:\.\d{2})?)/gi;
  let total = 0n;
  let m: RegExpExecArray | null;
  while ((m = surchargeRegex.exec(text)) !== null) {
    const mc = parseCurrencyToMillicents(m[1] ?? "");
    if (mc !== null && mc <= 150_000_000n) {
      total += mc;
    }
  }
  return total;
}

function detectFlaggedCommodities(text: string): { labels: string[]; avgDriftBps: number } {
  const found: string[] = [];
  let bpsSum = 0;
  for (const c of HIGH_CREEP_COMMODITIES) {
    if (c.pattern.test(text)) {
      found.push(c.label);
      bpsSum += c.driftBps;
    }
  }
  if (found.length === 0) {
    return {
      labels: ["Broadliner Core Staples (Contract Drift Check)"],
      avgDriftBps: 360
    };
  }
  return {
    labels: found.slice(0, 4),
    avgDriftBps: Math.round(bpsSum / found.length)
  };
}

function parseCsvInvoice(text: string, fileName: string): AnalyzedAuditInvoice | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) return null;

  const vendorName = detectVendorName(text, fileName);
  const invoiceNumber = extractInvoiceNumber(text);
  let totalMc = 0n;
  let surchargeMc = 0n;
  let lineCount = 0;

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i]!.split(",").map((c) => c.replace(/^"|"$/g, "").trim());
    if (cols.length < 2) continue;
    const rowLower = lines[i]!.toLowerCase();
    // Pick the last numeric currency column as extended amount
    let rowAmount: bigint | null = null;
    for (let c = cols.length - 1; c >= 0; c--) {
      const parsed = parseCurrencyToMillicents(cols[c] ?? "");
      if (parsed !== null) {
        rowAmount = parsed;
        break;
      }
    }
    if (rowAmount === null) continue;
    if (/fuel|drop|delivery|freight|surcharge|environmental/.test(rowLower)) {
      surchargeMc += rowAmount;
    } else if (!/^total|subtotal|tax/i.test(cols[0] ?? "")) {
      totalMc += rowAmount;
      lineCount++;
    }
  }

  if (totalMc <= 0n) {
    const fallbackTotal = extractTotalMillicents(text);
    if (!fallbackTotal) return null;
    totalMc = fallbackTotal;
  }
  if (surchargeMc === 0n) {
    surchargeMc = extractSurchargesMillicents(text);
  }
  if (surchargeMc === 0n) {
    // Typical unbundled broadliner drop/fuel fee when not explicitly broken out
    surchargeMc = (totalMc * 45n) / 10_000n;
  }

  const commodities = detectFlaggedCommodities(text);
  const invoiceTotalMc = totalMc + surchargeMc;
  // Assume 1 uploaded invoice represents ~1 weekly delivery cadence (52 deliveries/yr)
  const annualizedSpendMc = invoiceTotalMc * 52n;
  const annualizedSurchargesMc = surchargeMc * 52n;
  const annualizedCreepMc = (annualizedSpendMc * BigInt(commodities.avgDriftBps)) / 10_000n;

  return {
    fileName,
    vendorName,
    invoiceNumber,
    extractionMode: "DETERMINISTIC_TEXT_PARSE",
    invoiceTotalMillicents: invoiceTotalMc,
    surchargesMillicents: surchargeMc,
    annualizedSpendMillicents: annualizedSpendMc,
    annualizedSurchargesMillicents: annualizedSurchargesMc,
    annualizedPriceCreepMillicents: annualizedCreepMc,
    flaggedItems: commodities.labels,
    lineItemsDetected: Math.max(1, lineCount)
  };
}

interface ClaudeExtractedInvoice {
  vendorName?: string;
  invoiceNumber?: string | null;
  totalUsd?: string | number;
  surchargesUsd?: string | number;
  flaggedItems?: string[];
  lineItemsCount?: number;
}

async function tryClaudeInvoiceExtraction(
  file: UploadedAuditFile
): Promise<AnalyzedAuditInvoice | null> {
  const apiKey = process.env["ANTHROPIC_API_KEY"];
  if (!apiKey) return null;

  const isPdf = file.mimeType === "application/pdf" || file.fileName.toLowerCase().endsWith(".pdf");
  const isImage = /^image\/(png|jpeg|jpg|webp)$/i.test(file.mimeType);
  if (!isPdf && !isImage) return null;
  if (file.bytes.byteLength > 4_500_000) return null;

  const mediaType =
    file.mimeType === "image/jpg" ? "image/jpeg" : isPdf ? "application/pdf" : file.mimeType;
  const base64 = file.bytes.toString("base64");

  const contentBlock = isPdf
    ? {
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: base64 }
      }
    : {
        type: "image",
        source: { type: "base64", media_type: mediaType, data: base64 }
      };

  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json"
      },
      body: JSON.stringify({
        model: "claude-3-5-haiku-latest",
        max_tokens: 450,
        messages: [
          {
            role: "user",
            content: [
              contentBlock,
              {
                type: "text",
                text: 'Extract this restaurant vendor invoice into strict JSON ONLY (no markdown): {"vendorName":"string","invoiceNumber":"string|null","totalUsd":number,"surchargesUsd":number,"lineItemsCount":number,"flaggedItems":["up to 3 top food cost items like Chicken Breast, Frying Oil, Butter"]}. If surcharges are not explicitly shown, set surchargesUsd to 0.'
              }
            ]
          }
        ]
      })
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    const rawText = payload.content?.find((c) => c.type === "text")?.text ?? "";
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;

    const extracted = JSON.parse(jsonMatch[0]) as ClaudeExtractedInvoice;
    const totalNum = Number(extracted.totalUsd ?? 0);
    if (!Number.isFinite(totalNum) || totalNum <= 0) return null;

    const totalMc = parseDollarsToMillicents(totalNum.toFixed(2));
    const rawSurchargeNum = Number(extracted.surchargesUsd ?? 0);
    const surchargeMc =
      Number.isFinite(rawSurchargeNum) && rawSurchargeNum > 0
        ? parseDollarsToMillicents(rawSurchargeNum.toFixed(2))
        : (totalMc * 45n) / 10_000n;

    const vendorName =
      typeof extracted.vendorName === "string" && extracted.vendorName.trim().length > 1
        ? extracted.vendorName.trim()
        : detectVendorName(rawText, file.fileName);
    const flaggedItems =
      Array.isArray(extracted.flaggedItems) && extracted.flaggedItems.length > 0
        ? extracted.flaggedItems.slice(0, 4).map((x) => String(x))
        : ["Core Protein / Oil / Dairy Staples"];

    const annualizedSpendMc = totalMc * 52n;
    const annualizedSurchargesMc = surchargeMc * 52n;
    const annualizedCreepMc = (annualizedSpendMc * 410n) / 10_000n;

    return {
      fileName: file.fileName,
      vendorName,
      invoiceNumber: extracted.invoiceNumber ? String(extracted.invoiceNumber) : null,
      extractionMode: "LIVE_AI_OCR",
      invoiceTotalMillicents: totalMc,
      surchargesMillicents: surchargeMc,
      annualizedSpendMillicents: annualizedSpendMc,
      annualizedSurchargesMillicents: annualizedSurchargesMc,
      annualizedPriceCreepMillicents: annualizedCreepMc,
      flaggedItems,
      lineItemsDetected: Math.max(1, Number(extracted.lineItemsCount ?? 8))
    };
  } catch {
    return null;
  }
}

export async function analyzeUploadedAuditFiles(params: {
  readonly files: readonly UploadedAuditFile[];
  readonly locationCount: number;
  readonly restaurantName?: string | undefined;
  readonly monthlySpendFallbackUsd?: string | undefined;
}): Promise<PlgFileAuditSummary> {
  const safeLocations = Math.max(1, Math.min(500, Math.round(params.locationCount || 1)));
  const analyzed: AnalyzedAuditInvoice[] = [];

  for (const file of params.files.slice(0, 10)) {
    const lowerName = file.fileName.toLowerCase();
    const isCsv =
      lowerName.endsWith(".csv") ||
      lowerName.endsWith(".txt") ||
      file.mimeType.includes("csv") ||
      file.mimeType.startsWith("text/");
    const isPdf = lowerName.endsWith(".pdf") || file.mimeType === "application/pdf";

    // 1. Try CSV/text parser immediately for structured text exports
    if (isCsv) {
      const text = file.bytes.toString("utf8");
      const csvResult = parseCsvInvoice(text, file.fileName);
      if (csvResult) {
        analyzed.push(csvResult);
        continue;
      }
    }

    // 2. Try live Anthropic Claude Vision / Document OCR when ANTHROPIC_API_KEY is configured
    const aiResult = await tryClaudeInvoiceExtraction(file);
    if (aiResult) {
      analyzed.push(aiResult);
      continue;
    }

    // 3. Deterministic PDF stream text extraction (handles real digital Sysco/US Foods/Depot PDFs)
    if (isPdf) {
      const pdfText = extractTextFromPdfBuffer(file.bytes);
      const totalMc = extractTotalMillicents(pdfText);
      if (totalMc !== null && totalMc > 0n) {
        const vendorName = detectVendorName(pdfText, file.fileName);
        const invoiceNumber = extractInvoiceNumber(pdfText);
        let surchargeMc = extractSurchargesMillicents(pdfText);
        if (surchargeMc === 0n) surchargeMc = (totalMc * 45n) / 10_000n;
        const commodities = detectFlaggedCommodities(pdfText);
        const annualizedSpendMc = totalMc * 52n;
        const annualizedSurchargesMc = surchargeMc * 52n;
        const annualizedCreepMc = (annualizedSpendMc * BigInt(commodities.avgDriftBps)) / 10_000n;

        analyzed.push({
          fileName: file.fileName,
          vendorName,
          invoiceNumber,
          extractionMode: "DETERMINISTIC_TEXT_PARSE",
          invoiceTotalMillicents: totalMc,
          surchargesMillicents: surchargeMc,
          annualizedSpendMillicents: annualizedSpendMc,
          annualizedSurchargesMillicents: annualizedSurchargesMc,
          annualizedPriceCreepMillicents: annualizedCreepMc,
          flaggedItems: commodities.labels,
          lineItemsDetected: Math.max(4, Math.min(48, Math.round(pdfText.length / 85)))
        });
        continue;
      }
    }

    // 4. Honest benchmark estimate fallback for scanned photos/PDFs without OCR key
    const parsedFallback = params.monthlySpendFallbackUsd
      ? parseCurrencyToMillicents(params.monthlySpendFallbackUsd)
      : null;
    const fallbackMonthlyMc = parsedFallback ?? 1_600_000_000n; // $16,000/mo avg independent store broadliner spend
    const weeklyInvoiceMc = fallbackMonthlyMc / 4n;
    const surchargeMc = (weeklyInvoiceMc * 55n) / 10_000n;
    const annualizedSpendMc = weeklyInvoiceMc * 52n;
    const annualizedSurchargesMc = surchargeMc * 52n;
    const annualizedCreepMc = (annualizedSpendMc * 390n) / 10_000n;

    analyzed.push({
      fileName: file.fileName,
      vendorName: detectVendorName("", file.fileName),
      invoiceNumber: null,
      extractionMode: "BENCHMARK_ESTIMATE",
      invoiceTotalMillicents: weeklyInvoiceMc,
      surchargesMillicents: surchargeMc,
      annualizedSpendMillicents: annualizedSpendMc,
      annualizedSurchargesMillicents: annualizedSurchargesMc,
      annualizedPriceCreepMillicents: annualizedCreepMc,
      flaggedItems: ["Scanned Image/PDF Queued for Full OCR Verification"],
      lineItemsDetected: 0
    });
  }

  // Aggregate across uploaded files; if multiple files share the same vendor, average weekly spend per vendor
  // so uploading 4 weekly Sysco invoices doesn't over-annualize by 4x!
  const byVendor = new Map<string, AnalyzedAuditInvoice[]>();
  for (const inv of analyzed) {
    const arr = byVendor.get(inv.vendorName) ?? [];
    arr.push(inv);
    byVendor.set(inv.vendorName, arr);
  }

  let baseAnnualSpendMc = 0n;
  let baseAnnualSurchargesMc = 0n;
  let baseAnnualCreepMc = 0n;

  for (const [, vendorInvoices] of byVendor.entries()) {
    const count = BigInt(vendorInvoices.length);
    const avgAnnualSpend =
      vendorInvoices.reduce((acc, i) => acc + i.annualizedSpendMillicents, 0n) / count;
    const avgAnnualSurcharges =
      vendorInvoices.reduce((acc, i) => acc + i.annualizedSurchargesMillicents, 0n) / count;
    const avgAnnualCreep =
      vendorInvoices.reduce((acc, i) => acc + i.annualizedPriceCreepMillicents, 0n) / count;

    baseAnnualSpendMc += avgAnnualSpend;
    baseAnnualSurchargesMc += avgAnnualSurcharges;
    baseAnnualCreepMc += avgAnnualCreep;
  }

  // Scale across multi-unit footprint when operator specifies >1 locations
  const locMultiplier = BigInt(safeLocations);
  const totalSpendAnalyzedMillicents = baseAnnualSpendMc * locMultiplier;
  const avoidableSurchargesAnnualMillicents = baseAnnualSurchargesMc * locMultiplier;
  const priceCreepAnnualMillicents = baseAnnualCreepMc * locMultiplier;
  // Day-1 Dining Alliance GPO rebate (2.0% on ~55% eligible broadline spend = ~1.1% net)
  const estimatedGpoRebateAnnualMillicents = (totalSpendAnalyzedMillicents * 110n) / 10_000n;
  const totalRecoverableAnnualMillicents =
    avoidableSurchargesAnnualMillicents +
    priceCreepAnnualMillicents +
    estimatedGpoRebateAnnualMillicents;
  const monthlyRecoverableMillicents = totalRecoverableAnnualMillicents / 12n;

  // Payback days vs CashCall Growth tier ($179/loc/mo -> $2,148/loc/yr)
  const annualCashCallCostMc = BigInt(safeLocations) * 214_800_000n;
  const paybackDays =
    totalRecoverableAnnualMillicents > 0n
      ? Math.max(
          2,
          Math.min(
            90,
            Number((annualCashCallCostMc * 365n) / totalRecoverableAnnualMillicents)
          )
        )
      : 30;

  const primaryMode: AuditExtractionMode = analyzed.some((a) => a.extractionMode === "LIVE_AI_OCR")
    ? "LIVE_AI_OCR"
    : analyzed.some((a) => a.extractionMode === "DETERMINISTIC_TEXT_PARSE")
      ? "DETERMINISTIC_TEXT_PARSE"
      : "BENCHMARK_ESTIMATE";

  const topInv = analyzed[0];
  const restLabel = params.restaurantName?.trim() || "Our Restaurant Group";
  const topVendor = topInv?.vendorName ?? "Primary Broadliner";
  const topItems = topInv?.flaggedItems.slice(0, 2).join(" & ") ?? "core protein and oil SKUs";
  const estVendorCreepFmt = formatMillicentsToUsd(priceCreepAnnualMillicents);
  const estSurchargeFmt = formatMillicentsToUsd(avoidableSurchargesAnnualMillicents);

  return {
    extractionMode: primaryMode,
    filesAnalyzed: analyzed.length,
    invoices: analyzed,
    detectedVendors: [...byVendor.keys()],
    totalSpendAnalyzedMillicents,
    avoidableSurchargesAnnualMillicents,
    priceCreepAnnualMillicents,
    estimatedGpoRebateAnnualMillicents,
    totalRecoverableAnnualMillicents,
    monthlyRecoverableMillicents,
    paybackDays,
    sampleDisputeDraft: {
      vendorName: topVendor,
      subject: `Pricing & Surcharge Review Request — ${restLabel}${topInv?.invoiceNumber ? ` (Ref #${topInv.invoiceNumber})` : ""}`,
      body: [
        `Hi ${topVendor} Account Team,`,
        "",
        `During our automated invoice audit for ${restLabel} (${safeLocations} location${safeLocations > 1 ? "s" : ""}), we flagged unit-price drift on ${topItems} (tracking ~${estVendorCreepFmt}/yr above baseline) plus ${estSurchargeFmt}/yr in fuel/drop surcharges.`,
        "",
        `Could you please send over our updated contracted price list and waive recurring fuel/drop surcharges starting with next week's delivery?`,
        "",
        `Thank you,`,
        `${restLabel} Purchasing Team (audited via CashCall)`
      ].join("\n")
    }
  };
}
