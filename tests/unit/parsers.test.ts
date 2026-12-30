import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import ExcelJS from "exceljs";
import { Document, Packer, Paragraph } from "docx";
import { parseDocument, ParserError } from "@/modules/evidence/parsers";

function onePagePdf(text: string): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length + 31} >>\nstream\nBT /F1 12 Tf 20 100 Td (${text}) Tj ET\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

describe("document parsers", () => {
  it("parses text with line locations", async () => {
    const result = await parseDocument("brief.txt", Buffer.from("First line\nSecond line"));
    expect(result.format).toBe("text");
    expect(result.segments[0].location).toHaveProperty("line");
    expect(result.text).toContain("Second line");
  });

  it("parses a text PDF with page locations", async () => {
    const result = await parseDocument("brief.pdf", onePagePdf("Hello evidence"));
    expect(result.format).toBe("pdf");
    expect(result.pageCount).toBe(1);
    expect(result.text).toContain("Hello evidence");
    expect(result.segments[0].location).toEqual({ page: 1 });
    expect(result.imageOnly).toBe(false);
  });

  it("marks a PDF with no text layer as image-only", async () => {
    const result = await parseDocument("scan.pdf", onePagePdf(""));
    expect(result.imageOnly).toBe(true);
  });

  it("parses DOCX paragraphs", async () => {
    const document = new Document({
      sections: [{ children: [new Paragraph("Evidence from a proposal.")] }],
    });
    const result = await parseDocument("brief.docx", await Packer.toBuffer(document));
    expect(result.format).toBe("docx");
    expect(result.text).toContain("Evidence from a proposal.");
    expect(result.segments[0].location).toHaveProperty("paragraph");
  });

  it("parses XLSX rows with sheet and row locations", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Budget");
    sheet.addRow(["Item", "Cost"]);
    sheet.addRow(["Discovery", 1200]);
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    const result = await parseDocument("budget.xlsx", buffer);
    expect(result.format).toBe("xlsx");
    expect(result.text).toContain("Discovery");
    expect(result.segments[0].location).toMatchObject({ sheet: "Budget", row: 1 });
  });

  it("parses PPTX slide text", async () => {
    const zip = new JSZip();
    zip.file(
      "ppt/slides/slide1.xml",
      '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:t>Slide evidence</a:t></p:sld>',
    );
    const result = await parseDocument("deck.pptx", await zip.generateAsync({ type: "nodebuffer" }));
    expect(result.format).toBe("pptx");
    expect(result.segments[0].text).toContain("Slide evidence");
    expect(result.segments[0].location).toEqual({ slide: 1 });
  });

  it("rejects an Office archive that expands beyond the configured limit", async () => {
    const zip = new JSZip();
    zip.file("ppt/slides/slide1.xml", `<a:t>${"x".repeat(2_000)}</a:t>`);
    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    await expect(
      parseDocument("compressed.pptx", buffer, { maxZipUncompressedBytes: 100 }),
    ).rejects.toMatchObject({ code: "LIMIT_EXCEEDED" });
  });

  it("rejects unsupported and oversized files with safe errors", async () => {
    await expect(parseDocument("file.exe", Buffer.from("x"))).rejects.toMatchObject({
      code: "UNSUPPORTED_FORMAT",
    });
    await expect(
      parseDocument("large.txt", Buffer.from("too large"), { maxBytes: 2 }),
    ).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
    await expect(parseDocument("bad.pdf", Buffer.from("not a PDF"))).rejects.toBeInstanceOf(
      ParserError,
    );
  });
});
