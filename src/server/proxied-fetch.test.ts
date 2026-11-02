import assert from "node:assert/strict";
import test from "node:test";
import { describeDownloadProxy, downloadProxyUrl } from "@/server/proxied-fetch";

test("no proxy variables means direct downloads", () => {
  assert.equal(downloadProxyUrl({}), null);
  assert.equal(downloadProxyUrl({ HTTPS_PROXY: "   " }), null);
  assert.equal(describeDownloadProxy({}), "downloads=direct");
});

test("HTTPS_PROXY wins, lower-case and HTTP_PROXY are fallbacks", () => {
  assert.equal(downloadProxyUrl({ HTTPS_PROXY: "http://127.0.0.1:7897", HTTP_PROXY: "http://other:1" }), "http://127.0.0.1:7897");
  assert.equal(downloadProxyUrl({ https_proxy: "http://127.0.0.1:7897" }), "http://127.0.0.1:7897");
  assert.equal(downloadProxyUrl({ HTTP_PROXY: "http://127.0.0.1:7890 " }), "http://127.0.0.1:7890");
  assert.equal(describeDownloadProxy({ HTTPS_PROXY: "http://127.0.0.1:7897" }), "downloads=proxy(http://127.0.0.1:7897)");
});

test("CLASSROOM_DOWNLOAD_PROXY=0 forces direct downloads", () => {
  for (const flag of ["0", "false", "off", "NO"]) {
    assert.equal(downloadProxyUrl({ HTTPS_PROXY: "http://127.0.0.1:7897", CLASSROOM_DOWNLOAD_PROXY: flag }), null);
  }
  assert.equal(downloadProxyUrl({ HTTPS_PROXY: "http://127.0.0.1:7897", CLASSROOM_DOWNLOAD_PROXY: "1" }), "http://127.0.0.1:7897");
});
