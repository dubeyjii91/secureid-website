import test from "node:test";
import assert from "node:assert/strict";
import { extractScannedPdfText, MAX_SCANNED_PDF_PAGES } from "../src/scanned-pdf-ocr.mjs";

test("scanned PDF OCR renders, recognizes and cleans each page sequentially", async () => {
  const events = [];
  const text = await extractScannedPdfText({
    pageCount: 2,
    renderPage: async (page) => { events.push(`render:${page}`); return { uri: `file://page-${page}.jpg` }; },
    recognizePage: async (uri, page) => { events.push(`ocr:${page}`); return { text: `text ${page + 1}` }; },
    removePage: async (uri) => { events.push(`remove:${uri}`); },
    onProgress: ({ current }) => events.push(`progress:${current}`),
  });
  assert.equal(text, "Page 1\ntext 1\n\nPage 2\ntext 2");
  assert.deepEqual(events, [
    "render:0", "ocr:0", "remove:file://page-0.jpg", "progress:1",
    "render:1", "ocr:1", "remove:file://page-1.jpg", "progress:2",
  ]);
});

test("rendered page is cleaned when OCR throws", async () => {
  const removed = [];
  await assert.rejects(() => extractScannedPdfText({
    pageCount: 1,
    renderPage: async () => ({ uri: "file://page.jpg" }),
    recognizePage: async () => { throw new Error("OCR failed"); },
    removePage: async (uri) => removed.push(uri),
  }), /OCR failed/);
  assert.deepEqual(removed, ["file://page.jpg"]);
});

test("rejects oversized PDFs before rendering any page", async () => {
  let rendered = false;
  await assert.rejects(() => extractScannedPdfText({
    pageCount: MAX_SCANNED_PDF_PAGES + 1,
    renderPage: async () => { rendered = true; return { uri: "file://page.jpg" }; },
    recognizePage: async () => "",
    removePage: async () => undefined,
  }), /limited to 30 pages/);
  assert.equal(rendered, false);
});

test("keeps page numbers while skipping blank OCR results", async () => {
  const text = await extractScannedPdfText({
    pageCount: 3,
    renderPage: async (page) => ({ uri: `file://${page}.jpg` }),
    recognizePage: async (_uri, page) => page === 1 ? "  " : `content ${page + 1}`,
    removePage: async () => undefined,
  });
  assert.equal(text, "Page 1\ncontent 1\n\nPage 3\ncontent 3");
});
