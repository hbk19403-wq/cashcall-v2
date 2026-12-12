/**
 * CashCall v2.0 — Strict RFC-4180 CSV Parser for PMS Night-Audit & Folio Exports.
 * Rejects unclosed quotes and inconsistent column counts cleanly rather than silently guessing.
 */

export interface ParsedCsvTable {
  readonly headers: readonly string[];
  readonly rows: readonly Record<string, string>[];
}

export type CsvParseResult =
  | { readonly ok: true; readonly table: ParsedCsvTable }
  | { readonly ok: false; readonly reason: string };

export function parseStrictCsv(rawInput: Buffer | string): CsvParseResult {
  const text = (typeof rawInput === "string" ? rawInput : rawInput.toString("utf8"))
    .replace(/^\uFEFF/, "")
    .trim();

  if (text.length === 0) {
    return { ok: false, reason: "CSV file is empty." };
  }

  const matrix: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"') {
        if (next === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      if (field.trim().length > 0) {
        return {
          ok: false,
          reason: `Malformed CSV: unexpected quote inside unquoted field on row ${matrix.length + 1}.`
        };
      }
      field = "";
      inQuotes = true;
      continue;
    }

    if (ch === ",") {
      row.push(field.trim());
      field = "";
      continue;
    }

    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && next === "\n") {
        i++;
      }
      row.push(field.trim());
      field = "";
      if (row.some((cell) => cell.length > 0)) {
        matrix.push(row);
      }
      row = [];
      continue;
    }

    field += ch;
  }

  if (inQuotes) {
    return { ok: false, reason: "Malformed CSV: unterminated quoted string." };
  }

  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) {
    matrix.push(row);
  }

  if (matrix.length < 2) {
    return { ok: false, reason: "CSV must contain a header row and at least one data row." };
  }

  const headers = matrix[0]!.map((h) => h.trim());
  if (headers.some((h) => h.length === 0)) {
    return { ok: false, reason: "Malformed CSV: header row contains an empty column name." };
  }

  const rows: Record<string, string>[] = [];
  for (let r = 1; r < matrix.length; r++) {
    const cells = matrix[r]!;
    if (cells.length !== headers.length) {
      return {
        ok: false,
        reason: `Malformed CSV: row ${r + 1} has ${cells.length} columns, expected ${headers.length}.`
      };
    }
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]!] = cells[c]!;
    }
    rows.push(obj);
  }

  return { ok: true, table: { headers, rows } };
}
