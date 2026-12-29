import type { NextConfig } from "next";

const config: NextConfig = {
  basePath: "/coursework",
  output: "standalone",
  outputFileTracingExcludes: { "/*": ["./data/**", "./.env*"] },
  poweredByHeader: false,
  serverExternalPackages: ["sharp"],
  async redirects() {
    return [{source:"/private/index.html",destination:"/view/private",permanent:false}];
  },
  async headers() {
    return [
      { source:"/:path*", headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "same-origin" },
        { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline'" + (process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "") + "; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: blob: https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'" },
      ] },
      { source:"/view/private", headers: [
        { key: "Referrer-Policy", value: "no-referrer" },
      ] },
    ];
  },
};
export default config;
