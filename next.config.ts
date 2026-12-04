import type { NextConfig } from "next";
// Static export for GitHub Pages. All links and data fetches are relative, so no base path is needed.
const config: NextConfig = { output: "export", assetPrefix: "./", images: { unoptimized: true } };
export default config;
