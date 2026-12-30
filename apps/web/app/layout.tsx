import { SCRIPT_TEMA } from '@/components/inicio/tema';
import type { Metadata, Viewport } from 'next';
import { SiteFooter } from '@/components/SiteFooter';
import { CabezaProvider } from '@/components/tienda/CabezaContexto';
import { BlackTicketRoot } from '@boletera/ui';
import { TenantBrandProvider } from '@/components/TenantBrand';
import { buildOrganizationWebsiteJsonLd } from '@/lib/seo/event-jsonld';
import { getSiteOrigin } from '@/lib/site-url';
import { fetchTenantCurrent, tenantThemeStyle } from '@/lib/tenant';
// El sistema de diseno va PRIMERO: define los --bl-* de los que
// derivan los tokens locales. Sin esta linea cada pantalla caia a
// su reserva codificada a mano y las familias de gris no concordaban.
import '@boletera/ui/src/styles/theme.scss';
import './globals.css';
import { blackTicketFontVars } from './fonts';
import { TrackingBootstrap } from '@/lib/tracking';
import { tiendaGrande } from '@/lib/tienda/interruptor';
import { RegistroErrores } from '@/components/RegistroErrores';

// Next 16 pide el color de la barra del navegador en `viewport`, no en `metadata` (avisaba en cada página).
export const viewport: Viewport = { themeColor: '#000000' };

export async function generateMetadata(): Promise<Metadata> {
  const [tenant, origin] = await Promise.all([fetchTenantCurrent(), getSiteOrigin()]);
  const favicon = tenant.theme?.faviconUrl?.trim();
  return {
    metadataBase: new URL(origin),
    title: `Black Ticket | Boletos oficiales`,
    description: `Compra boletos oficiales en ${tenant.name}: inventario real, mapa de asientos y pagos Banorte.`,
    manifest: '/manifest.webmanifest',
    appleWebApp: {
      capable: true,
      title: 'Black Ticket',
      statusBarStyle: 'black-translucent',
    },
    icons: {
      icon: favicon || '/favicon.png',
      apple: favicon || '/apple-icon.png',
    },
    openGraph: {
      siteName: tenant.name,
      locale: 'es_MX',
      type: 'website',
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [tenant, origin, grande] = await Promise.all([
    fetchTenantCurrent(),
    getSiteOrigin(),
    tiendaGrande(),
  ]);
  // Solo se descarga con la tienda en grande encendida.
  const piezas = grande ? await import('@/components/grande/CabezaGrande') : null;
  const brand = {
    name: tenant.name,
    logoUrl: tenant.theme?.logoUrl ?? null,
    faviconUrl: tenant.theme?.faviconUrl ?? null,
    primaryColor: tenant.theme?.primaryColor ?? null,
    secondaryColor: tenant.theme?.secondaryColor ?? null,
  };
  const siteJsonLd = buildOrganizationWebsiteJsonLd({
    origin,
    name: tenant.name,
    logoUrl: tenant.theme?.logoUrl,
  });

  return (
    <html
      lang="es"
      data-theme="light"
      // Toda la tienda en fondo oscuro (30-12-2026, en espera del visto bueno de Adam). Para volver a la clara de antes:
      // `grande ? 'oscuro' : undefined`.
      data-bt-tema="oscuro"
      data-tienda={grande ? 'grande' : undefined}
      // Next 16 avisa en consola si hay scroll-behavior suave y falta este atributo (cambia el desplazamiento al navegar).
      data-scroll-behavior="smooth"
      suppressHydrationWarning
      style={tenantThemeStyle(tenant.theme)}
    >
      <head>
        <meta name="theme-color" content="#000000" />
        {/* Tema guardado y marca `bt-js` antes de pintar, una sola vez para todo el sitio. Dentro de un componente,
            React avisa «Encountered a script tag» al navegar del lado del cliente. */}
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_TEMA }} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(siteJsonLd) }}
        />
      </head>
      <body className={blackTicketFontVars}>
        <TenantBrandProvider value={brand}>
          <BlackTicketRoot density="compra" className="app-shell">
            <TrackingBootstrap />
            <RegistroErrores />
            {piezas ? (
              <CabezaProvider cabeza={<piezas.CabezaGrande />} pie={<piezas.PieGrande />}>
                <div className="app-shell__content">{children}</div>
                <SiteFooter grande />
              </CabezaProvider>
            ) : (
              <>
                <div className="app-shell__content">{children}</div>
                <SiteFooter />
              </>
            )}
          </BlackTicketRoot>
        </TenantBrandProvider>
      </body>
    </html>
  );
}
