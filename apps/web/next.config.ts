import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // El distintivo de Next en desarrollo tapa contenido en el teléfono y el capataz lo marca.
  devIndicators: false,
  // El modo estricto monta, desmonta y vuelve a montar en desarrollo: el lienzo 3D (react-three-fiber)
  // pierde su contexto WebGL en ese ciclo y la vista 3D salía en blanco. En producción no aplica.
  reactStrictMode: false,
  transpilePackages: ['@boletera/ui', '@boletera/venue-3d', '@boletera/venue-engine'],
  sassOptions: {
    includePaths: ['../../packages/ui/src/styles'],
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        pathname: '/**',
      },
    ],
  },
};

export default nextConfig;
