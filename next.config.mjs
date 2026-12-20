/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  images: {
    // static export requires a known optimizer; disable remote patterns and unoptimized for static hosting
    unoptimized: true,
    remotePatterns: [],
  },
  // Produce static HTML/CSS/JS in /out for direct Firebase Hosting upload
  output: 'export',
  trailingSlash: true,
  async redirects() {
    return [
      { source: '/r/:code', destination: '/register?ref=:code', permanent: false },
    ];
  },
  async rewrites() {
    // Same-origin /api/** to master API during NEXT DEV ONLY (the static export
    // build ignores rewrites; production uses Firebase Hosting rewrites → Cloud Run).
    const backend = process.env.NEXT_PUBLIC_MASTER_API_URL || 'http://localhost:5000';
    return [
      {
        source: '/api/:path*',
        destination: `${backend}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
