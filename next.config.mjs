/** @type {import("next").NextConfig} */
const nextConfig = {
  experimental: {
    useTypeScriptCli: false,
  },
  reactStrictMode: true,
  poweredByHeader: false,
  output: "standalone",
};

export default nextConfig;
