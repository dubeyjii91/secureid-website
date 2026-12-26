export type ScannedPdfOcrOptions = {
  pageCount: number;
  renderPage: (pageIndex: number) => Promise<{ uri: string }>;
  recognizePage: (uri: string, pageIndex: number) => Promise<string | { text?: string | null }>;
  removePage: (uri: string) => Promise<unknown>;
  onProgress?: (progress: { current: number; total: number }) => void;
};
export const MAX_SCANNED_PDF_PAGES: 30;
export function extractScannedPdfText(options: ScannedPdfOcrOptions): Promise<string>;
