/** @type {import('next').NextConfig} */
const nextConfig = {
  // A self-contained server in .next/standalone: the image ships only what the app needs to run.
  output: "standalone",
  poweredByHeader: false,
};

export default nextConfig;
