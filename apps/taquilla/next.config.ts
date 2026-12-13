import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  devIndicators: false,
  transpilePackages: ['@boletera/shared', '@boletera/ui', '@boletera/venue-engine'],
};

export default nextConfig;
