/** @type {import('next').NextConfig} */
const nextConfig = {
  // Genomics connectors run inside Inngest steps (Node runtime), not the edge.
  logging: { serverFunctions: false, incomingRequests: false },
  output: "standalone",
  reactStrictMode: true,
};

module.exports = nextConfig;
