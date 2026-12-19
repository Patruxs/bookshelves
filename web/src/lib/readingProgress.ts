import { readStorage, STORAGE_KEYS, writeStorage } from "./storage";

export interface ReadingPosition {
  page: number;
  pages: number;
  anchorPage: number;
  x: number;
  y: number;
  scale: string;
  updatedAt: number;
}

function isPageNumber(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1;
}

function isReadingPosition(value: unknown): value is ReadingPosition {
  if (!value || typeof value !== "object") return false;
  const { page, pages, anchorPage, x, y, scale, updatedAt } = value as Record<string, unknown>;
  return (
    isPageNumber(page) &&
    isPageNumber(pages) &&
    isPageNumber(anchorPage) &&
    page <= pages &&
    anchorPage <= pages &&
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    typeof scale === "string" &&
    scale !== "" &&
    Number.isFinite(updatedAt)
  );
}

function readPositions(): Record<string, unknown> {
  const stored = readStorage<unknown>(STORAGE_KEYS.reading, null);
  return stored && typeof stored === "object" && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
}

export function loadReadingPosition(key: string): ReadingPosition | null {
  const positions = readPositions();
  const position = Object.hasOwn(positions, key) ? positions[key] : null;
  return isReadingPosition(position) ? position : null;
}

export function saveReadingPosition(key: string, position: ReadingPosition): void {
  writeStorage(STORAGE_KEYS.reading, { ...readPositions(), [key]: position });
}
