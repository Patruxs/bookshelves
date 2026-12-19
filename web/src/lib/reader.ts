const PROXY_BASE = (import.meta.env.VITE_BOOK_PROXY_URL ?? "").replace(/\/+$/, "");

export const isReaderAvailable = PROXY_BASE !== "";

export function assetName(downloadUrl: string): string {
  const path = downloadUrl.split(/[?#]/)[0];
  const name = path.slice(path.lastIndexOf("/") + 1);
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

export function readerFileUrl(downloadUrl: string): string {
  return `${PROXY_BASE}/${encodeURIComponent(assetName(downloadUrl))}`;
}
