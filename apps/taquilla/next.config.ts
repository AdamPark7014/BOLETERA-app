import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Sistema único: el interruptor se decide al construir, para que /venta siga estática y abra sin red.
  env: {
    NEXT_PUBLIC_SISTEMA_UNICO:
      process.env.SISTEMA_UNICO === '1' || process.env.NEXT_PUBLIC_SISTEMA_UNICO === '1' ? '1' : '',
  },
  // El arte de los eventos (póster y `artwork`) vive en la API; se pide por el mismo origen, igual que en la tienda.
  // Sin esto la miniatura del evento salía rota (/media/... daba 404 en este dominio).
  async rewrites() {
    const api = (process.env.API_INTERNAL_URL || 'http://localhost:4000/api/v1').replace(/\/$/, '');
    return [
      { source: '/media/posters/:file', destination: `${api}/media/posters/:file` },
      { source: '/media/art/:path*', destination: `${api}/media/art/:path*` },
    ];
  },
  devIndicators: false,
  // Una segunda copia local (p. ej. contra otra API de prueba) necesita su propia carpeta de compilación.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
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
