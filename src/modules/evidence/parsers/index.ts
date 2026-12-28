import mammoth from "mammoth";

const MAX_BYTES = 10 * 1024 * 1024;

export interface ParsedDocument {
  text: string;
  format: string;
}

export async function parseDocument(fileName: string, data: Buffer): Promise<ParsedDocument> {
  if (data.byteLength > MAX_BYTES) {
    throw new Error("File too large");
  }
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".txt") || lower.endsWith(".md")) {
    return { text: data.toString("utf8"), format: "text" };
  }
  if (lower.endsWith(".docx")) {
    const result = await mammoth.extractRawText({ buffer: data });
    return { text: result.value, format: "docx" };
  }
  if (lower.endsWith(".pdf")) {
    // pdf-parse is ESM/CJS; use dynamic import
    const pdfParseModule: any = await import("pdf-parse");
    const pdfParse = pdfParseModule.default ?? pdfParseModule;
    const result = await pdfParse(data);
    return { text: result.text, format: "pdf" };
  }
  if (lower.endsWith(".xlsx")) {
    const ExcelJS = await import("exceljs");
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(data as any);
    const texts: string[] = [];
    workbook.eachSheet((sheet) => {
      sheet.eachRow((row) => {
        texts.push((row.values as any)?.join?.(" ") ?? "");
      });
    });
    return { text: texts.join("\n"), format: "xlsx" };
  }
  if (lower.endsWith(".pptx")) {
    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(data);
    const slideFiles = Object.keys(zip.files).filter((n) => n.startsWith("ppt/slides/slide") && n.endsWith(".xml"));
    const texts: string[] = [];
    for (const name of slideFiles) {
      const entry = zip.files[name];
      if (!entry) continue;
      const xml = await entry.async("string");
      texts.push(xml.replace(/<[^>]+>/g, " "));
    }
    return { text: texts.join("\n"), format: "pptx" };
  }
  throw new Error("Unsupported format");
}
