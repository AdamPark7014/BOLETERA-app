import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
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
