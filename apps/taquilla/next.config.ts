import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  devIndicators: false,
  // El modo estricto monta dos veces en desarrollo y el lienzo 3D pierde su contexto WebGL (igual que en la tienda).
  reactStrictMode: false,
  transpilePackages: [
    '@boletera/shared',
    '@boletera/ui',
    '@boletera/venue-3d',
    '@boletera/venue-engine',
  ],
};

export default nextConfig;
