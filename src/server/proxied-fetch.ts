import { EnvHttpProxyAgent, fetch as undiciFetch } from "undici";

/** The part of a fetch Response that clip downloads use; identical for Node's and undici's fetch. */
export type DownloadResponse = Readonly<{
  ok: boolean;
  status: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

export type DownloadFetch = (
  url: string,
  init: Readonly<{ signal?: AbortSignal }>,
) => Promise<DownloadResponse>;

/** `process.env` or any plain map of variables (tests pass literals). */
export type EnvLike = Readonly<Record<string, string | undefined>>;

const OFF = new Set(["0", "false", "off", "no"]);

/**
 * The proxy provider downloads tunnel through, or null for a direct connection.
 *
 * Node's global `fetch` ignores HTTPS_PROXY. On this machine that meant 69 KB/s direct against
 * 298 KB/s through the proxy for the same fal clip, and half of every lesson's clips lost to the
 * 60 s archive timeout. The download path therefore picks the proxy up explicitly (honouring
 * NO_PROXY). CLASSROOM_DOWNLOAD_PROXY=0 forces direct downloads even when a proxy is configured.
 */
export function downloadProxyUrl(env: EnvLike): string | null {
  const flag = env.CLASSROOM_DOWNLOAD_PROXY?.trim().toLowerCase() ?? "";
  if (OFF.has(flag)) return null;
  const configured = env.HTTPS_PROXY ?? env.https_proxy ?? env.HTTP_PROXY ?? env.http_proxy ?? "";
  const trimmed = configured.trim();
  return trimmed ? trimmed : null;
}

export function describeDownloadProxy(env: EnvLike): string {
  const url = downloadProxyUrl(env);
  return url ? `downloads=proxy(${url})` : "downloads=direct";
}

let agent: EnvHttpProxyAgent | null | undefined;

/** fetch for provider media: through the configured proxy, or Node's own fetch when there is none. */
export const downloadFetch: DownloadFetch = (url, init) => {
  if (agent === undefined) {
    agent = downloadProxyUrl(process.env) === null ? null : new EnvHttpProxyAgent();
  }
  if (agent === null) return fetch(url, { signal: init.signal });
  return undiciFetch(url, { signal: init.signal, dispatcher: agent });
};
