const PROD_API_URL = "https://praharipay-production.up.railway.app/api/v1";

const normalizeApiUrl = (value?: string): string | null => {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.replace(/\/+$/, "");
};

// Netlify serves a static export, so NEXT_PUBLIC_API_URL must be available
// at build time. If it is missing, fall back to the deployed backend instead
// of localhost so the public site still works.
export const API_BASE_URL =
  normalizeApiUrl(process.env.NEXT_PUBLIC_API_URL) ?? PROD_API_URL;
