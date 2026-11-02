import { listRecordings } from "@/server/recording-library";
import { RECORDINGS_ROOT, recordingLibraryIo } from "@/server/classroom-runtime-instance";
import type { RecordingsResponse } from "@/lib/classroom-contract";

export const runtime = "nodejs";

// Read-only catalogue of saved lessons and clips for the replay lobby. Titles and topics only:
// never a prompt, an expanded prompt or a provider URL.
export async function GET(): Promise<Response> {
  const body: RecordingsResponse = {
    ok: true,
    recordings: await listRecordings(RECORDINGS_ROOT, recordingLibraryIo),
  };
  return Response.json(body, { headers: { "cache-control": "no-store" } });
}
