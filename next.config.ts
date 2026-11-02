import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The Next.js dev-tools badge (the "N" menu: Route / Bundler / Preferences) is Next's own,
  // dev-only, English-only debug menu. Kept, but moved out of the corner where the classroom's
  // language pill and settings button live.
  devIndicators: { position: "top-left" },
  // undici's EnvHttpProxyAgent tunnels provider clip downloads through HTTPS_PROXY on the server
  // (Node's own fetch ignores it). Keep it a Node module rather than a bundled one.
  serverExternalPackages: ["undici"],
};

export default nextConfig;
