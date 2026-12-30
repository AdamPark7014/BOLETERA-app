import type { Metadata } from 'next';
import Link from 'next/link';
import { Crumbs } from '@/components/Crumbs';
import { SiteHeader } from '@/components/SiteHeader';
import { TemasAyuda } from '@/components/TemasAyuda';
import { PaginaAyuda } from '@/components/grande/PaginaAyuda';
import { fetchTenantCurrent } from '@/lib/tenant';
import { tiendaGrande } from '@/lib/tienda/interruptor';
import styles from '../legal.module.scss';

export async function generateMetadata(): Promise<Metadata> {
  const tenant = await fetchTenantCurrent();
  return {
    title: `Ayuda | ${tenant.name}`,
    description:
      'Cómo comprar boletos, entrar al evento, transferir entradas, pedir factura y solicitar un reembolso.',
  };
}

export default async function AyudaPage() {
  if (await tiendaGrande()) return <PaginaAyuda />;
  return (
    <>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className={styles.page}>
        <Crumbs items={[{ label: 'Inicio', href: '/' }, { label: 'Ayuda' }]} />
        <h1>Ayuda</h1>
        <div className={styles.ayuda}>
          <div className={styles.temas}>
            <TemasAyuda />
          </div>

          <div className={`${styles.footerLinks} ${styles.filas}`}>
            <Link href="/terminos">Términos y condiciones</Link>
            <Link href="/privacidad">Aviso de privacidad</Link>
            <Link href="/eliminar-cuenta" className={styles.peligro}>
              Eliminar mi cuenta
            </Link>
          </div>
        </div>
      </main>
    </>
  );
}
