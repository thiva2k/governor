import { MoneyValue } from "../../domain/money";
import { normalizeImportColumn, type ImportMapping } from "./import-mapper";

const MAX_FIELD_LENGTH = 10_000;
const SUPPORTED_CURRENCY = "LKR";

export interface ParsedImportRow {
  readonly rowNumber: number;
  readonly effectiveDate: string;
  readonly amount: string;
  readonly merchant?: string;
  readonly description?: string;
  readonly providerTransactionId?: string;
  readonly raw: Readonly<Record<string, string>>;
}

export interface ParseImportCsvInput {
  readonly text: string;
  readonly accountId: string;
  readonly provider: "MANUAL";
  readonly currency: string;
  readonly mapping: ImportMapping;
  readonly delimiter?: "," | "\t";
  readonly decimalSeparator?: "." | ",";
}

export interface ParsedImportCsv {
  readonly headers: readonly string[];
  readonly rows: readonly ParsedImportRow[];
}

export function sanitizeCsvExportCell(value: string): string {
  return /^[=+\-@]/.test(value) ? `'${value}` : value;
}

export function parseImportCsv(input: ParseImportCsvInput): ParsedImportCsv {
  if (input.currency !== SUPPORTED_CURRENCY) throw new RangeError("Unsupported import currency");
  if (!input.text || input.text.trim().length === 0) throw new RangeError("CSV input must not be empty");
  if (input.text.includes("\0")) throw new RangeError("CSV input must not contain NUL bytes");
  if (!input.accountId.trim()) throw new RangeError("Target account must be trusted request context");

  const records = parseRecords(input.text, input.delimiter ?? ",");
  const [headers, ...data] = records;
  if (!headers || headers.length === 0 || headers.some((header) => header.trim().length === 0)) throw new RangeError("CSV headers are required");
  const normalizedHeaders = headers.map(normalizeImportColumn);
  if (new Set(normalizedHeaders).size !== normalizedHeaders.length) throw new RangeError("CSV has duplicate headers after normalization");

  const mapping = resolveMapping(input.mapping, headers);
  const rows = data.map((record, index) => {
    if (record.length !== headers.length) throw new RangeError(`CSV row ${index + 2} is ragged`);
    const raw = Object.freeze(Object.fromEntries(headers.map((header, column) => [header, record[column] ?? ""])));
    const effectiveDate = parseLocalDate(record[mapping.date] ?? "");
    const amount = parseAmount(record[mapping.amount] ?? "", input.decimalSeparator ?? ".");
    return Object.freeze({
      rowNumber: index + 2,
      effectiveDate,
      amount,
      ...(mapping.merchant === undefined || !record[mapping.merchant]?.trim() ? {} : { merchant: record[mapping.merchant]!.trim() }),
      ...(mapping.description === undefined || !record[mapping.description]?.trim() ? {} : { description: record[mapping.description]!.trim() }),
      ...(mapping.providerTransactionId === undefined || !record[mapping.providerTransactionId]?.trim() ? {} : { providerTransactionId: record[mapping.providerTransactionId]!.trim() }),
      raw,
    });
  });
  return Object.freeze({ headers: Object.freeze([...headers]), rows: Object.freeze(rows) });
}

function resolveMapping(mapping: ImportMapping, headers: readonly string[]) {
  if (!mapping.dateColumn?.trim()) throw new RangeError("Import mapping must select a date column");
  if (!mapping.amountColumn?.trim()) throw new RangeError("Import mapping must select an amount column");
  const indexes = new Map(headers.map((header, index) => [normalizeImportColumn(header), index]));
  const find = (column: string | undefined, label: string): number | undefined => {
    if (!column) return undefined;
    const index = indexes.get(normalizeImportColumn(column));
    if (index === undefined) throw new RangeError(`Import mapping references unknown ${label} column`);
    return index;
  };
  return {
    date: find(mapping.dateColumn, "date")!, amount: find(mapping.amountColumn, "amount")!, merchant: find(mapping.merchantColumn, "merchant"),
    description: find(mapping.descriptionColumn, "description"), providerTransactionId: find(mapping.providerTransactionIdColumn, "provider transaction ID"),
  };
}

function parseRecords(text: string, delimiter: "," | "\t"): readonly string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!;
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') { field += '"'; index += 1; } else quoted = false;
      } else field += character;
    } else if (character === '"') {
      if (field.length > 0) throw new RangeError("CSV quote must begin a field");
      quoted = true;
    } else if (character === delimiter) {
      record.push(checkField(field)); field = "";
    } else if (character === "\n") {
      record.push(checkField(field)); records.push(record); record = []; field = "";
    } else if (character !== "\r") field += character;
    if (field.length > MAX_FIELD_LENGTH) throw new RangeError("CSV field exceeds maximum length");
  }
  if (quoted) throw new RangeError("CSV contains malformed quotes");
  if (field.length > 0 || record.length > 0) { record.push(checkField(field)); records.push(record); }
  return records;
}

function checkField(value: string): string {
  if (value.length > MAX_FIELD_LENGTH) throw new RangeError("CSV field exceeds maximum length");
  return value;
}

function parseLocalDate(value: string): string {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  const sriLankan = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  const parts = iso ? [iso[1], iso[2], iso[3]] : sriLankan ? [sriLankan[3], sriLankan[2], sriLankan[1]] : undefined;
  if (!parts) throw new RangeError("Import date must be strict YYYY-MM-DD or DD/MM/YYYY");
  const [year, month, day] = parts.map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day!));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month! - 1 || date.getUTCDate() !== day) throw new RangeError("Import date is invalid");
  return `${parts[0]}-${parts[1]}-${parts[2]}`;
}

function parseAmount(input: string, decimalSeparator: "." | ","): string {
  let value = input.trim();
  const negative = value.startsWith("-") || (value.startsWith("(") && value.endsWith(")")) || value.endsWith("-");
  if (value.startsWith("-")) value = value.slice(1);
  if (value.startsWith("(") && value.endsWith(")")) value = value.slice(1, -1);
  if (value.endsWith("-")) value = value.slice(0, -1);
  const grouping = decimalSeparator === "." ? "," : ".";
  const escapedGrouping = grouping === "." ? "\\." : grouping;
  const escapedDecimal = decimalSeparator === "." ? "\\." : decimalSeparator;
  const numberPattern = new RegExp(`^(?:\\d{1,3}(?:${escapedGrouping}\\d{3})+|\\d+)(?:${escapedDecimal}\\d+)?$`);
  if (!numberPattern.test(value)) throw new RangeError("Import amount is not a structurally valid finite decimal");
  const canonical = value.replaceAll(grouping, "").replace(decimalSeparator, ".");
  const amount = MoneyValue.parse(`${negative ? "-" : ""}${canonical}`).raw;
  if (amount === "0.00" || amount === "-0.00") throw new RangeError("Import amount must not be zero");
  return amount;
}
