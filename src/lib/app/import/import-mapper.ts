export interface ImportMappingInput {
  readonly dateColumn?: string;
  readonly amountColumn?: string;
  readonly merchantColumn?: string;
  readonly descriptionColumn?: string;
  readonly providerTransactionIdColumn?: string;
}

export interface ImportMapping {
  readonly dateColumn?: string;
  readonly amountColumn?: string;
  readonly merchantColumn?: string;
  readonly descriptionColumn?: string;
  readonly providerTransactionIdColumn?: string;
}

export function normalizeImportColumn(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-LK");
}

export function createImportMapping(input: ImportMappingInput): ImportMapping {
  const values = Object.values(input).filter((value): value is string => typeof value === "string" && value.trim().length > 0);
  if (new Set(values.map(normalizeImportColumn)).size !== values.length) {
    throw new RangeError("Import mapping contains duplicate columns");
  }
  return Object.freeze({ ...input });
}
