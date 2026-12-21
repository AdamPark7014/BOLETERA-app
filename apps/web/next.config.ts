import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // El distintivo de Next en desarrollo tapa contenido en el teléfono y el capataz lo marca.
  devIndicators: false,
  // Una compilación aparte (p. ej. para el capataz) sin pisar la de `next dev` (mismo arreglo que el panel).
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  // El modo estricto monta, desmonta y vuelve a montar en desarrollo: el lienzo 3D (react-three-fiber)
  // pierde su contexto WebGL en ese ciclo y la vista 3D salía en blanco. En producción no aplica.
  reactStrictMode: false,
  transpilePackages: ['@boletera/ui', '@boletera/venue-3d', '@boletera/venue-engine'],
  sassOptions: {
    includePaths: ['../../packages/ui/src/styles'],
  },
  // El arte que genera la API («Crear evento con IA») se sirve desde la misma web: así next/image lo
  // optimiza como imagen local y no hay que abrir otro dominio.
  async rewrites() {
    const api = (process.env.API_INTERNAL_URL || 'http://localhost:4000/api/v1').replace(/\/$/, '');
    return [
      { source: '/media/posters/:file', destination: `${api}/media/posters/:file` },
      // Arte del evento (`artwork`): la API lo sirve en sus anchos y formatos; la web lo pide por el mismo origen.
      { source: '/media/art/:path*', destination: `${api}/media/art/:path*` },
    ];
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
