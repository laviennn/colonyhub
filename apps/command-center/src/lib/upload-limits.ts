/** Shared by the browser and the server. Vercel refuses request bodies above 4.5 MB. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const UPLOAD_TYPES = [...IMAGE_TYPES, 'application/pdf'];

/** A draft with every row and text at its limit is about 550 kB. */
export const PROPOSAL_MAX_BYTES = 1024 * 1024;

export type UploadPurpose = 'pengeluaran' | 'pembayaran' | 'honor-kol' | 'portofolio';

export type UploadedFile = {
  id: string;
  /** The public address. Null for private files, and for the local folder. */
  url: string | null;
  originalName: string;
  contentType: string;
  byteSize: number;
};

/** For a report with two long texts, and for a portfolio page in two languages. */
export const REPORT_MAX_BYTES = 256 * 1024;
export const PORTFOLIO_MAX_BYTES = 256 * 1024;
