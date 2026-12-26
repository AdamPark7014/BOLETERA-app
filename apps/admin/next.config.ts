import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Sistema único: compilar con `SISTEMA_UNICO=1` enciende también la pestaña Precios (que se decide al construir).
  // Apagado no se agrega nada: la configuración es la de siempre.
  ...(process.env.SISTEMA_UNICO === '1' ? { env: { NEXT_PUBLIC_SISTEMA_UNICO: '1' } } : {}),
  // El arte de los eventos (póster y `artwork`) vive en la API; se pide por el mismo origen, igual que en la tienda.
  // Sin esto la miniatura del evento salía rota (/media/... daba 404 en este dominio).
  async rewrites() {
    const api = (process.env.API_INTERNAL_URL || 'http://localhost:4000/api/v1').replace(/\/$/, '');
    return [
      { source: '/media/posters/:file', destination: `${api}/media/posters/:file` },
      { source: '/media/art/:path*', destination: `${api}/media/art/:path*` },
    ];
  },
  // El distintivo de desarrollo de Next tapaba la primera pestaña de la barra inferior.
  devIndicators: false,
  // Una segunda copia local (p. ej. contra otra API de prueba) necesita su propia carpeta de compilación.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  transpilePackages: ['@boletera/ui', '@boletera/venue-3d', '@boletera/venue-engine'],
  // «Ajustes» sin sección abría un 404; la redirección va aquí y no en una página (en desarrollo, redirect() desde
  // una página da un error de Performance.measure).
  async redirects() {
    return [{ source: '/settings', destination: '/settings/organization', permanent: false }];
  },
};

export default nextConfig;
