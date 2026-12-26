export const MAX_SCANNED_PDF_PAGES = 30;

export async function extractScannedPdfText({
  pageCount,
  renderPage,
  recognizePage,
  removePage,
  onProgress,
}) {
  if (!Number.isInteger(pageCount) || pageCount < 1) {
    throw new Error("The PDF does not contain any readable pages.");
  }
  if (pageCount > MAX_SCANNED_PDF_PAGES) {
    throw new Error(`Scanned PDF OCR is limited to ${MAX_SCANNED_PDF_PAGES} pages per run.`);
  }

  const extractedPages = [];
  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    let rendered = null;
    try {
      rendered = await renderPage(pageIndex);
      const result = await recognizePage(rendered.uri, pageIndex);
      const text = (typeof result === "string" ? result : result?.text || "").trim();
      if (text) extractedPages.push(`Page ${pageIndex + 1}\n${text}`);
    } finally {
      if (rendered?.uri) {
        await removePage(rendered.uri).catch(() => undefined);
      }
    }
    onProgress?.({ current: pageIndex + 1, total: pageCount });
  }
  return extractedPages.join("\n\n").trim();
}
