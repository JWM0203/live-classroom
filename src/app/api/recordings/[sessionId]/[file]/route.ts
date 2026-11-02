import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { toClassroomSessionId } from "@/lib/classroom-boundaries";
import {
  contentLengthOf,
  contentRangeHeader,
  parseRangeHeader,
  resolveRecordingPath,
} from "@/server/recording-media";

export const runtime = "nodejs";

type RecordingRouteContext = Readonly<{
  params: Promise<{ sessionId: string; file: string }>;
}>;

const RECORDINGS_ROOT = join(process.cwd(), "recordings");

function baseHeaders(): Record<string, string> {
  return {
    "content-type": "video/mp4",
    "accept-ranges": "bytes",
    "cache-control": "private, max-age=3600",
  };
}

function streamOf(path: string, start?: number, end?: number): ReadableStream {
  const node =
    start === undefined || end === undefined
      ? createReadStream(path)
      : createReadStream(path, { start, end });
  return Readable.toWeb(node) as ReadableStream;
}

export async function GET(
  request: Request,
  context: RecordingRouteContext,
): Promise<Response> {
  const params = await context.params;
  let sessionId: string;
  try {
    sessionId = toClassroomSessionId(params.sessionId);
  } catch {
    return new Response(null, { status: 404 });
  }
  const path = resolveRecordingPath(RECORDINGS_ROOT, sessionId, params.file);
  if (path === null) return new Response(null, { status: 404 });

  let size: number;
  try {
    const stats = await stat(path);
    if (!stats.isFile()) return new Response(null, { status: 404 });
    size = stats.size;
  } catch {
    return new Response(null, { status: 404 });
  }

  const requested = parseRangeHeader(request.headers.get("range"), size);
  if (requested.kind === "unsatisfiable") {
    return new Response(null, {
      status: 416,
      headers: { ...baseHeaders(), "content-range": `bytes */${size}` },
    });
  }
  if (requested.kind === "partial") {
    const { range } = requested;
    return new Response(streamOf(path, range.start, range.end), {
      status: 206,
      headers: {
        ...baseHeaders(),
        "content-range": contentRangeHeader(range, size),
        "content-length": String(contentLengthOf(range)),
      },
    });
  }
  return new Response(streamOf(path), {
    status: 200,
    headers: { ...baseHeaders(), "content-length": String(size) },
  });
}
