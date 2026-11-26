import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  outputFileTracingRoot: process.cwd(),
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'firebasestorage.googleapis.com' },
      { protocol: 'https', hostname: 'storage.googleapis.com' },
    ],
  },
  experimental: {
    optimizePackageImports: ['lucide-react', 'recharts', 'date-fns'],
    cpus: 2,
  },
  webpack: (config, { dev }) => {
    config.resolve.alias = {
      ...config.resolve.alias,
      "react-redux": path.resolve(process.cwd(), "node_modules/react-redux"),
      "immer": path.resolve(process.cwd(), "node_modules/immer"),
      "reselect": path.resolve(process.cwd(), "node_modules/reselect"),
    };
    if (dev) {
      // Prevent massive disk cache serialization that causes ArrayBuffer allocation failures
      config.cache = {
        type: 'memory',
      };
    }
    return config;
  },
  async redirects() {
    return [
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'www.cycleflow.site' }],
        destination: 'https://cycleflow.site/:path*',
        permanent: true,
      },
      { source: '/admin', destination: '/dashboard', permanent: false },
      { source: '/admin/inventory', destination: '/inventory', permanent: false },
      { source: '/admin/expenses', destination: '/expenses', permanent: false },
      { source: '/admin/reports', destination: '/reports', permanent: false },
      { source: '/admin/analytics', destination: '/analytics', permanent: false },
      { source: '/admin/fleet', destination: '/fleet', permanent: false },
      { source: '/admin/bookings', destination: '/bookings', permanent: false },
      { source: '/admin/customers', destination: '/customers', permanent: false },
      { source: '/admin/staff', destination: '/staff', permanent: false },
      { source: '/admin/pos', destination: '/pos', permanent: false },
      { source: '/admin/settings', destination: '/settings', permanent: false },
    ];
  },
};

export default nextConfig;
