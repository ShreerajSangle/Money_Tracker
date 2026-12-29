import type { NextConfig } from "next";

// The Content-Security-Policy is set per request in src/proxy.ts, because it carries a nonce.
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  // "same-origin", not "no-referrer": the latter blanks the Origin header that protects form posts.
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" }, // no other site can show or load anything from here
  { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Room for a 4 MB receipt. src/lib/receipts.ts checks the size and type.
  experimental: {
    serverActions: { bodySizeLimit: "4.5mb" },
    // Going back to a page seen in the last half minute is instant. This lives only in that browser tab's memory:
    // saving anything, refreshing or signing out empties it.
    staleTimes: { dynamic: 30 },
  },
  // Photos are read by a separate worker that loads its own files, which the build can't see.
  serverExternalPackages: ["tesseract.js"],
  outputFileTracingIncludes: {
    "/*": [
      "node_modules/@tesseract.js-data/eng/4.0.0_best_int/*",
      "node_modules/tesseract.js/src/**/*",
      "node_modules/.pnpm/tesseract.js@*/node_modules/*",
      "node_modules/.pnpm/tesseract.js-core@*/node_modules/tesseract.js-core/{package.json,*lstm.js,*lstm.wasm}",
      "node_modules/.pnpm/{bmp-js,is-url,regenerator-runtime,wasm-feature-detect,zlibjs}@*/node_modules/*/**/*",
    ],
  },
  turbopack: {
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
  headers: async () => [{ source: "/:path*", headers: securityHeaders }],
};

export default nextConfig;
