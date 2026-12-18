import type { ParsedPdfReport } from "./types";

export async function extractPdfReportText(file: File): Promise<ParsedPdfReport> {
  const pdfjsLib = await import("pdfjs-dist");
  pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;

  const pageTexts: string[] = [];
  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const strings = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .filter(Boolean);
    pageTexts.push(`[Page ${pageNum}] ${strings.join(" ")}`);
  }

  const fullText = pageTexts.join("\n").replace(/\s{2,}/g, " ").trim();
  const clipped = fullText.slice(0, 28000);

  return {
    filename: file.name,
    pageCount: pdf.numPages,
    text: clipped,
    preview: clipped.slice(0, 320),
    charCount: fullText.length,
  };
}
