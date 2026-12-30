import mammoth from "mammoth";

export type ParserErrorCode =
  | "UNSUPPORTED_FORMAT"
  | "FILE_TOO_LARGE"
  | "PARSE_FAILED"
  | "LIMIT_EXCEEDED";

export class ParserError extends Error {
  constructor(
    readonly code: ParserErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ParserError";
  }
}

export interface ParsedSegment {
  text: string;
  location: Record<string, string | number>;
}

export interface ParsedDocument {
  text: string;
  format: "text" | "pdf" | "docx" | "xlsx" | "pptx";
  segments: ParsedSegment[];
  pageCount?: number;
  imageOnly?: boolean;
}

export interface ParserLimits {
  maxBytes: number;
  maxExtractedChars: number;
  maxPdfPages: number;
  maxDocxParagraphs: number;
  maxSheets: number;
  maxRowsPerSheet: number;
  maxSlides: number;
  maxZipEntries: number;
  maxZipUncompressedBytes: number;
  maxZipEntryBytes: number;
}

export const DEFAULT_PARSER_LIMITS: ParserLimits = {
  maxBytes: 10 * 1024 * 1024,
  maxExtractedChars: 2_000_000,
  maxPdfPages: 200,
  maxDocxParagraphs: 10_000,
  maxSheets: 100,
  maxRowsPerSheet: 10_000,
  maxSlides: 300,
  maxZipEntries: 2_000,
  maxZipUncompressedBytes: 100 * 1024 * 1024,
  maxZipEntryBytes: 30 * 1024 * 1024,
};

function byteLimitError(): ParserError {
  return new ParserError("FILE_TOO_LARGE", "This file is larger than the 10 MB indexing limit.");
}

function checkTextLimit(total: { chars: number }, text: string, limit: number): void {
  total.chars += text.length;
  if (total.chars > limit) {
    throw new ParserError(
      "LIMIT_EXCEEDED",
      "This file contains more text than can be indexed safely.",
    );
  }
}

async function inspectZip(
  data: Buffer,
  limits: ParserLimits,
  JSZip: typeof import("jszip"),
): Promise<import("jszip")> {
  let zip: import("jszip");
  try {
    zip = await JSZip.loadAsync(data);
  } catch {
    throw new ParserError("PARSE_FAILED", "This file is not a readable Office document.");
  }
  const entries = Object.values(zip.files);
  if (entries.length > limits.maxZipEntries) {
    throw new ParserError("LIMIT_EXCEEDED", "This document contains too many embedded files.");
  }
  let total = 0;
  for (const entry of entries) {
    const internal = entry as unknown as {
      _data?: { uncompressedSize?: number };
    };
    const size = internal._data?.uncompressedSize ?? 0;
    if (size > limits.maxZipEntryBytes) {
      throw new ParserError("LIMIT_EXCEEDED", "This document contains an oversized embedded file.");
    }
    total += size;
    if (total > limits.maxZipUncompressedBytes) {
      throw new ParserError("LIMIT_EXCEEDED", "This document expands beyond the safe limit.");
    }
  }
  return zip;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#([0-9]+);/g, (_, decimal: string) =>
      String.fromCodePoint(Number.parseInt(decimal, 10)),
    );
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    const maybe = value as {
      text?: unknown;
      result?: unknown;
      richText?: { text?: unknown }[];
    };
    if (Array.isArray(maybe.richText)) {
      return maybe.richText.map((part) => String(part.text ?? "")).join("");
    }
    if (maybe.text !== undefined) return String(maybe.text);
    if (maybe.result !== undefined) return String(maybe.result);
  }
  return "";
}

function textSegments(
  text: string,
  locationName: string,
  limits: ParserLimits,
  total: { chars: number },
): ParsedSegment[] {
  const lines = text.split(/\r?\n/);
  const segments: ParsedSegment[] = [];
  let buffer: string[] = [];
  let start = 1;
  let buffered = 0;
  const flush = (lineEnd: number) => {
    if (buffer.length === 0) return;
    const body = buffer.join("\n");
    segments.push({
      text: body,
      location: { [locationName]: start, [locationName === "line" ? "lineEnd" : "paragraphEnd"]: lineEnd },
    });
    buffer = [];
    buffered = 0;
  };
  lines.forEach((line, index) => {
    checkTextLimit(total, `${line}\n`, limits.maxExtractedChars);
    buffer.push(line);
    buffered += line.length;
    if (buffered >= 8_000) flush(index + 1);
    if (buffer.length === 0) start = index + 2;
  });
  flush(lines.length);
  return segments;
}

export async function parseDocument(
  fileName: string,
  data: Buffer,
  overrides: Partial<ParserLimits> = {},
): Promise<ParsedDocument> {
  const limits = { ...DEFAULT_PARSER_LIMITS, ...overrides };
  if (data.byteLength > limits.maxBytes) throw byteLimitError();
  const lower = fileName.toLowerCase();
  const total = { chars: 0 };

  try {
    if (lower.endsWith(".txt") || lower.endsWith(".md")) {
      const text = data.toString("utf8").replace(/\u0000/g, "");
      checkTextLimit(total, text, limits.maxExtractedChars);
      return {
        text,
        format: "text",
        segments: textSegments(text, "line", limits, { chars: 0 }),
      };
    }

    if (lower.endsWith(".pdf")) {
      const { PDFParse } = await import("pdf-parse");
      const parser = new PDFParse({ data });
      try {
        const result = await parser.getText();
        if (result.total > limits.maxPdfPages) {
          throw new ParserError("LIMIT_EXCEEDED", "This PDF has too many pages to index safely.");
        }
        const pages: ParsedSegment[] = [];
        let combined = "";
        for (const page of result.pages) {
          const text = page.text ?? "";
          checkTextLimit(total, text, limits.maxExtractedChars);
          pages.push({ text, location: { page: page.num } });
          combined += `${combined ? "\n\n" : ""}${text}`;
        }
        return {
          text: combined,
          format: "pdf",
          segments: pages,
          pageCount: result.total,
          imageOnly: result.total > 0 && combined.trim().length === 0,
        };
      } finally {
        await parser.destroy().catch(() => undefined);
      }
    }

    if (lower.endsWith(".docx")) {
      const JSZip = (await import("jszip")).default;
      await inspectZip(data, limits, JSZip);
      const result = await mammoth.extractRawText({ buffer: data });
      const paragraphs = result.value.split(/\r?\n/);
      if (paragraphs.length > limits.maxDocxParagraphs) {
        throw new ParserError("LIMIT_EXCEEDED", "This document has too many paragraphs to index.");
      }
      const segments: ParsedSegment[] = [];
      paragraphs.forEach((paragraph, index) => {
        if (!paragraph.trim()) return;
        checkTextLimit(total, paragraph, limits.maxExtractedChars);
        segments.push({ text: paragraph, location: { paragraph: index + 1 } });
      });
      return { text: result.value, format: "docx", segments };
    }

    if (lower.endsWith(".xlsx")) {
      const JSZip = (await import("jszip")).default;
      await inspectZip(data, limits, JSZip);
      const ExcelJS = await import("exceljs");
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(data as unknown as Parameters<typeof workbook.xlsx.load>[0]);
      const segments: ParsedSegment[] = [];
      let sheetCount = 0;
      for (const sheet of workbook.worksheets) {
        sheetCount += 1;
        if (sheetCount > limits.maxSheets) {
          throw new ParserError("LIMIT_EXCEEDED", "This workbook has too many sheets to index.");
        }
        let rowCount = 0;
        sheet.eachRow((row) => {
          rowCount += 1;
          if (rowCount > limits.maxRowsPerSheet) {
            throw new ParserError("LIMIT_EXCEEDED", "This worksheet has too many rows to index.");
          }
          const values = Array.isArray(row.values) ? row.values.slice(1) : [];
          const text = values.map(cellText).filter((value) => value.trim()).join("\t");
          if (!text.trim()) return;
          checkTextLimit(total, text, limits.maxExtractedChars);
          segments.push({ text, location: { sheet: sheet.name, row: row.number } });
        });
      }
      return {
        text: segments.map((segment) => segment.text).join("\n"),
        format: "xlsx",
        segments,
      };
    }

    if (lower.endsWith(".pptx")) {
      const JSZip = (await import("jszip")).default;
      const zip = await inspectZip(data, limits, JSZip);
      const slideNames = Object.keys(zip.files)
        .map((name) => {
          const match = /^ppt\/slides\/slide(\d+)\.xml$/.exec(name);
          return match ? { name, number: Number(match[1]) } : null;
        })
        .filter((item): item is { name: string; number: number } => item !== null)
        .sort((a, b) => a.number - b.number);
      if (slideNames.length > limits.maxSlides) {
        throw new ParserError("LIMIT_EXCEEDED", "This presentation has too many slides to index.");
      }
      const segments: ParsedSegment[] = [];
      for (const slide of slideNames) {
        const xml = await zip.files[slide.name].async("string");
        const parts: string[] = [];
        for (const match of xml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)) {
          parts.push(decodeXmlEntities(match[1] ?? ""));
        }
        const text = parts.join("\n");
        if (!text.trim()) continue;
        checkTextLimit(total, text, limits.maxExtractedChars);
        segments.push({ text, location: { slide: slide.number } });
      }
      return {
        text: segments.map((segment) => segment.text).join("\n\n"),
        format: "pptx",
        segments,
      };
    }

    throw new ParserError("UNSUPPORTED_FORMAT", "Only text, PDF, DOCX, XLSX and PPTX files can be indexed.");
  } catch (error) {
    if (error instanceof ParserError) throw error;
    throw new ParserError("PARSE_FAILED", "The file could not be parsed. It may be damaged or password protected.");
  }
}
