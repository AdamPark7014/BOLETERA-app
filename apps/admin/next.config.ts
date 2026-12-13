import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // El distintivo de desarrollo de Next tapaba la primera pestaña de la barra inferior.
  devIndicators: false,
  transpilePackages: ['@boletera/ui', '@boletera/venue-3d', '@boletera/venue-engine'],
  // «Ajustes» sin sección abría un 404; la redirección va aquí y no en una página (en desarrollo, redirect() desde
  // una página da un error de Performance.measure).
  async redirects() {
    return [{ source: '/settings', destination: '/settings/organization', permanent: false }];
  },
};

export default nextConfig;
