import { isAbsolute, join, relative, resolve } from "node:path";

/** Only zero-padded two-digit scene clips are servable today. */
export const RECORDING_FILE_PATTERN = /^scene-\d{2}\.mp4$/;

export type ByteRange = Readonly<{ start: number; end: number }>;

export type RangeRequest =
  /** No usable Range header: serve the whole file with 200. */
  | Readonly<{ kind: "full" }>
  /** A single satisfiable range: serve 206. */
  | Readonly<{ kind: "partial"; range: ByteRange }>
  /** A syntactically valid but unsatisfiable range: serve 416. */
  | Readonly<{ kind: "unsatisfiable" }>;

function isDigits(value: string): boolean {
  return value.length > 0 && /^\d+$/.test(value);
}

/**
 * Parses a single-range `Range: bytes=...` header against a known file size.
 *
 * Malformed headers are ignored (RFC 9110 allows a server to serve the whole
 * representation); syntactically valid but out-of-bounds ranges are unsatisfiable.
 */
export function parseRangeHeader(header: string | null | undefined, size: number): RangeRequest {
  if (!header) return { kind: "full" };
  const trimmed = header.trim();
  if (!trimmed.toLowerCase().startsWith("bytes=")) return { kind: "full" };
  const spec = trimmed.slice("bytes=".length).trim();
  // Multi-range responses need multipart/byteranges; serving the whole file is legal instead.
  if (spec.includes(",")) return { kind: "full" };
  const separator = spec.indexOf("-");
  if (separator < 0) return { kind: "full" };
  const rawStart = spec.slice(0, separator).trim();
  const rawEnd = spec.slice(separator + 1).trim();

  if (rawStart === "") {
    // Suffix form: the last N bytes.
    if (!isDigits(rawEnd)) return { kind: "full" };
    const suffix = Number(rawEnd);
    if (suffix === 0 || size === 0) return { kind: "unsatisfiable" };
    const start = Math.max(0, size - suffix);
    return { kind: "partial", range: { start, end: size - 1 } };
  }

  if (!isDigits(rawStart)) return { kind: "full" };
  const start = Number(rawStart);
  if (size === 0 || start >= size) return { kind: "unsatisfiable" };
  if (rawEnd === "") {
    return { kind: "partial", range: { start, end: size - 1 } };
  }
  if (!isDigits(rawEnd)) return { kind: "full" };
  const requestedEnd = Number(rawEnd);
  if (requestedEnd < start) return { kind: "unsatisfiable" };
  return { kind: "partial", range: { start, end: Math.min(requestedEnd, size - 1) } };
}

export function contentLengthOf(range: ByteRange): number {
  return range.end - range.start + 1;
}

export function contentRangeHeader(range: ByteRange, size: number): string {
  return `bytes ${range.start}-${range.end}/${size}`;
}

/**
 * Resolves `<root>/<sessionId>/<file>` and refuses anything that escapes `root`.
 * Returns null when the file name is not an allowed recording file or the path escapes.
 */
export function resolveRecordingPath(
  root: string,
  sessionId: string,
  file: string,
): string | null {
  if (!RECORDING_FILE_PATTERN.test(file)) return null;
  if (sessionId.includes("/") || sessionId.includes("\\")) return null;
  const rootPath = resolve(root);
  const candidate = resolve(join(rootPath, sessionId, file));
  const inside = relative(rootPath, candidate);
  if (!inside || inside.startsWith("..") || isAbsolute(inside)) return null;
  return candidate;
}
