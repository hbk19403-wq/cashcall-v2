/**
 * CashCall v2.0 — Pure Node.js Binary PDF Text Extractor (Zero External Dependencies)
 *
 * Extracts structured text lines from real binary `%PDF-1.x` files (including both
 * uncompressed and `FlateDecode` zlib-compressed content streams, literal strings `(...)`,
 * hex strings `<...>`, `Tj` and `TJ` operators, and `Td`/`TD`/`T*`/`Tm` line transitions).
 *
 * Also provides `buildMinimalNightAuditPdf()` to generate valid standard `%PDF-1.4`
 * binary documents for tests and fixtures.
 */

import zlib from "node:zlib";

const MAX_DECOMPRESSED_STREAM_BYTES = 10 * 1024 * 1024; // 10 MB zip-bomb cap

export type PdfExtractResult =
  | { readonly ok: true; readonly lines: readonly string[] }
  | { readonly ok: false; readonly reason: string };

function decodePdfLiteralString(src: string, startIndex: number): { text: string; endIndex: number } {
  let out = "";
  let depth = 0;
  let i = startIndex;

  while (i < src.length) {
    const ch = src[i]!;
    if (ch === "\\") {
      const next = src[i + 1] ?? "";
      if (next === "n") {
        out += "\n";
        i += 2;
      } else if (next === "r") {
        out += "\r";
        i += 2;
      } else if (next === "t") {
        out += "\t";
        i += 2;
      } else if (next === "b") {
        out += "\b";
        i += 2;
      } else if (next === "f") {
        out += "\f";
        i += 2;
      } else if (next === "(" || next === ")" || next === "\\") {
        out += next;
        i += 2;
      } else if (next === "\r" || next === "\n") {
        // Line continuation
        i += next === "\r" && src[i + 2] === "\n" ? 3 : 2;
      } else if (/[0-7]/.test(next)) {
        const octMatch = /^[0-7]{1,3}/.exec(src.slice(i + 1));
        const oct = octMatch ? octMatch[0] : next;
        out += String.fromCharCode(parseInt(oct, 8));
        i += 1 + oct.length;
      } else {
        out += next;
        i += 2;
      }
      continue;
    }

    if (ch === "(") {
      if (depth > 0) out += "(";
      depth++;
      i++;
      continue;
    }

    if (ch === ")") {
      depth--;
      i++;
      if (depth <= 0) {
        return { text: out, endIndex: i };
      }
      out += ")";
      continue;
    }

    out += ch;
    i++;
  }

  return { text: out, endIndex: i };
}

function decodePdfHexString(hex: string): string {
  const clean = hex.replace(/\s+/g, "");
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  // Detect UTF-16BE BOM (FEFF)
  if (padded.toUpperCase().startsWith("FEFF") && padded.length >= 4) {
    let out = "";
    for (let i = 4; i + 3 < padded.length; i += 4) {
      out += String.fromCharCode(parseInt(padded.slice(i, i + 4), 16));
    }
    return out;
  }
  let out = "";
  for (let i = 0; i + 1 < padded.length; i += 2) {
    out += String.fromCharCode(parseInt(padded.slice(i, i + 2), 16));
  }
  return out;
}

function extractLinesFromContentStream(streamText: string): string[] {
  const lines: string[] = [];
  let currentLine = "";

  const flushLine = () => {
    const trimmed = currentLine.replace(/\s+/g, " ").trim();
    if (trimmed.length > 0) {
      lines.push(trimmed);
    }
    currentLine = "";
  };

  // Scan BT ... ET text blocks cleanly
  const btEtRe = /\bBT\b([\s\S]*?)\bET\b/g;
  for (const blockMatch of streamText.matchAll(btEtRe)) {
    const block = blockMatch[1] ?? "";
    let i = 0;
    let pendingArrayText = "";
    let lastNumTokens: number[] = [];

    while (i < block.length) {
      const ch = block[i]!;

      // Skip whitespace
      if (/\s/.test(ch)) {
        i++;
        continue;
      }

      // Skip comments
      if (ch === "%") {
        while (i < block.length && block[i] !== "\n" && block[i] !== "\r") i++;
        continue;
      }

      // Literal string (...)
      if (ch === "(") {
        const decoded = decodePdfLiteralString(block, i);
        pendingArrayText += decoded.text;
        i = decoded.endIndex;
        continue;
      }

      // Hex string <...> (not dictionary <<)
      if (ch === "<" && block[i + 1] !== "<") {
        const end = block.indexOf(">", i + 1);
        if (end === -1) break;
        pendingArrayText += decodePdfHexString(block.slice(i + 1, end));
        i = end + 1;
        continue;
      }

      // TJ array [...]
      if (ch === "[") {
        i++;
        let arrText = "";
        while (i < block.length && block[i] !== "]") {
          const c = block[i]!;
          if (c === "(") {
            const dec = decodePdfLiteralString(block, i);
            arrText += dec.text;
            i = dec.endIndex;
          } else if (c === "<" && block[i + 1] !== "<") {
            const end = block.indexOf(">", i + 1);
            if (end === -1) break;
            arrText += decodePdfHexString(block.slice(i + 1, end));
            i = end + 1;
          } else if (c === "-" || /\d/.test(c)) {
            let numStr = "";
            while (i < block.length && /[\d.-]/.test(block[i]!)) {
              numStr += block[i];
              i++;
            }
            const kerning = Number(numStr);
            // Large negative kerning in PDF TJ arrays represents column/word spacing
            if (Number.isFinite(kerning) && kerning <= -180 && !arrText.endsWith(" ")) {
              arrText += " ";
            }
          } else {
            i++;
          }
        }
        if (block[i] === "]") i++;
        pendingArrayText += arrText;
        continue;
      }

      // Numbers or operators
      let token = "";
      while (
        i < block.length &&
        !/[\s()<>[\]{}/%]/.test(block[i]!)
      ) {
        token += block[i];
        i++;
      }

      if (token.length === 0) {
        i++;
        continue;
      }

      if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(token)) {
        lastNumTokens.push(Number(token));
        if (lastNumTokens.length > 6) lastNumTokens.shift();
        continue;
      }

      if (token === "Tj" || token === "TJ") {
        if (pendingArrayText.length > 0) {
          if (currentLine.length > 0 && !currentLine.endsWith(" ") && !pendingArrayText.startsWith(" ")) {
            currentLine += " ";
          }
          currentLine += pendingArrayText;
          pendingArrayText = "";
        }
        lastNumTokens = [];
      } else if (token === "'" || token === '"') {
        flushLine();
        if (pendingArrayText.length > 0) {
          currentLine = pendingArrayText;
          pendingArrayText = "";
        }
        lastNumTokens = [];
      } else if (token === "T*") {
        flushLine();
        lastNumTokens = [];
      } else if (token === "Td" || token === "TD") {
        const ty = lastNumTokens.length >= 2 ? lastNumTokens[lastNumTokens.length - 1]! : 0;
        if (Math.abs(ty) >= 2) {
          flushLine();
        } else if (currentLine.length > 0 && !currentLine.endsWith(" ")) {
          currentLine += " ";
        }
        lastNumTokens = [];
      } else if (token === "Tm") {
        // Explicit text positioning matrix; start a new line when moving vertically
        flushLine();
        lastNumTokens = [];
      } else {
        lastNumTokens = [];
      }
    }

    flushLine();
  }

  return lines;
}

/**
 * Extracts text lines from a real binary PDF buffer (uncompressed or FlateDecode).
 */
export function extractTextLinesFromPdf(input: Buffer | string): PdfExtractResult {
  const buf = typeof input === "string" ? Buffer.from(input, "latin1") : input;
  if (buf.length < 16) {
    return { ok: false, reason: "PDF file is empty or truncated." };
  }

  const headerProbe = buf.subarray(0, 1024).toString("latin1");
  if (!headerProbe.includes("%PDF-")) {
    return { ok: false, reason: "Invalid PDF file: missing %PDF- signature header." };
  }

  const latin = buf.toString("latin1");
  const allLines: string[] = [];
  let cursor = 0;
  let streamsFound = 0;

  while (cursor < latin.length) {
    const streamIdx = latin.indexOf("stream", cursor);
    if (streamIdx === -1) break;

    // Look back for the stream's dictionary (up to 512 bytes) to detect /FlateDecode
    const dictStart = Math.max(0, latin.lastIndexOf("<<", streamIdx));
    const dictSlice = latin.slice(dictStart, streamIdx);
    const isFlate = /\/FlateDecode\b/.test(dictSlice);

    let dataStart = streamIdx + 6;
    if (latin[dataStart] === "\r" && latin[dataStart + 1] === "\n") {
      dataStart += 2;
    } else if (latin[dataStart] === "\n" || latin[dataStart] === "\r") {
      dataStart += 1;
    }

    const endIdx = latin.indexOf("endstream", dataStart);
    if (endIdx === -1) {
      return { ok: false, reason: "Malformed PDF: stream missing matching endstream marker." };
    }

    streamsFound++;
    let rawBytes = buf.subarray(dataStart, endIdx);
    // Trim trailing CR/LF right before endstream
    while (
      rawBytes.length > 0 &&
      (rawBytes[rawBytes.length - 1] === 0x0a || rawBytes[rawBytes.length - 1] === 0x0d)
    ) {
      rawBytes = rawBytes.subarray(0, rawBytes.length - 1);
    }

    let decodedText = "";
    if (isFlate) {
      try {
        const inflated = zlib.inflateSync(rawBytes, {
          maxOutputLength: MAX_DECOMPRESSED_STREAM_BYTES
        });
        decodedText = inflated.toString("latin1");
      } catch {
        // Non-text binary streams (e.g. embedded fonts/images) or corrupt stream
        cursor = endIdx + 9;
        continue;
      }
    } else {
      decodedText = rawBytes.toString("latin1");
    }

    if (decodedText.includes("BT") && decodedText.includes("ET")) {
      allLines.push(...extractLinesFromContentStream(decodedText));
    }

    cursor = endIdx + 9;
  }

  if (streamsFound === 0 || allLines.length === 0) {
    return {
      ok: false,
      reason:
        "No extractable text lines found in PDF. If this is a scanned image PDF, export the text PDF or CSV directly from your PMS."
    };
  }

  return { ok: true, lines: allLines };
}

function escapePdfLiteral(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

/**
 * Generates a valid, spec-compliant binary `%PDF-1.4` document containing the given lines
 * (optionally FlateDecode-compressed). Used to create genuine binary PMS PDF fixtures.
 */
export function buildMinimalNightAuditPdf(
  lines: readonly string[],
  options?: { readonly compress?: boolean }
): Buffer {
  const compress = options?.compress ?? true;
  const contentOps: string[] = ["BT", "/F1 9 Tf", "12 TL", "36 756 Td"];
  for (let i = 0; i < lines.length; i++) {
    const escaped = escapePdfLiteral(lines[i]!);
    contentOps.push(i === 0 ? `(${escaped}) Tj` : `T* (${escaped}) Tj`);
  }
  contentOps.push("ET");
  const rawStream = Buffer.from(contentOps.join("\n"), "latin1");
  const streamPayload = compress ? zlib.deflateSync(rawStream) : rawStream;

  const objects: Buffer[] = [
    Buffer.from("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n", "latin1"),
    Buffer.from("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n", "latin1"),
    Buffer.from(
      "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n",
      "latin1"
    ),
    Buffer.from(
      "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n",
      "latin1"
    ),
    Buffer.concat([
      Buffer.from(
        `5 0 obj\n<< /Length ${streamPayload.length}${compress ? " /Filter /FlateDecode" : ""} >>\nstream\n`,
        "latin1"
      ),
      streamPayload,
      Buffer.from("\nendstream\nendobj\n", "latin1")
    ])
  ];

  const header = Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "latin1");
  const chunks: Buffer[] = [header];
  const offsets: number[] = [];
  let offset = header.length;

  for (const obj of objects) {
    offsets.push(offset);
    chunks.push(obj);
    offset += obj.length;
  }

  const xrefStart = offset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    xref += `${String(off).padStart(10, "0")} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, "latin1"));
  return Buffer.concat(chunks);
}
