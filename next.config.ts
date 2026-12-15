import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  serverExternalPackages: ["postgres", "xlsx", "exceljs", "pdfjs-dist"],
  // SheetJS is loaded at runtime inside a worker thread (legacy .xls), so it must ship with the server.
  // pdf.js loads its worker file at runtime (group timetables are read from PDF).
  outputFileTracingIncludes: { "/**": ["./node_modules/xlsx/**/*", "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"] },
  poweredByHeader: false,
  // Provider reports are uploaded through a server action (max 10 MB, checked again on the server).
  experimental: { serverActions: { bodySizeLimit: "11mb" } },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
