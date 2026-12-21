import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalDraftNotice } from '@/components/LegalDraftNotice';
import { Crumbs } from '@/components/Crumbs';
import { SiteHeader } from '@/components/SiteHeader';
import { legal, pendientes, type ClaveLegal } from '@/lib/legal-datos';
import { fetchTenantCurrent } from '@/lib/tenant';
import styles from '../legal.module.scss';

export async function generateMetadata(): Promise<Metadata> {
  const tenant = await fetchTenantCurrent();
  return {
    title: `Eliminar mi cuenta | ${tenant.name}`,
    description: `Cómo eliminar tu cuenta de ${tenant.name} y tus datos, desde la app o la web, y qué se conserva por ley.`,
  };
}

/*
 * Página pública para eliminar la cuenta: Google Play la pide en la ficha («Eliminación de la cuenta y de los datos»)
 * y debe abrirse sin iniciar sesión. Describe lo que hace de verdad `DELETE /auth/me`
 * (apps/api/src/modules/auth/account-deletion.service.ts): la cuenta se anonimiza al momento, se borran los datos de la
 * persona y se conserva lo que la contabilidad y la ley obligan (órdenes sin datos personales y facturas).
 */
const CLAVES: ClaveLegal[] = ['correoPrivacidad'];

export default async function EliminarCuentaPage() {
  const tenant = await fetchTenantCurrent();
  const marca = tenant.name;
  const correo = legal('correoPrivacidad');
  return (
    <>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className={styles.page}>
        <Crumbs items={[{ label: 'Cartelera', href: '/' }, { label: 'Eliminar mi cuenta' }]} />
        <h1>Eliminar mi cuenta</h1>
        <p className={styles.updated}>
          Cómo borrar tu cuenta de {marca} y tus datos personales. Es inmediato y no tiene costo.
        </p>

        <LegalDraftNotice className={styles.draftNotice} pendientes={pendientes(CLAVES)} />

        <h2 id="app">Desde la app</h2>
        <ol>
          <li>Abre la app de {marca} y entra con tu cuenta.</li>
          <li>Ve a la pestaña «Perfil».</li>
          <li>Baja hasta el final y toca «Eliminar mi cuenta».</li>
          <li>Confirma con tu contraseña, o con Google o Apple si entras con ellos.</li>
        </ol>

        <h2 id="web">Desde la web</h2>
        <ol>
          <li>
            Entra a <Link href="/login?next=/cuenta">tu cuenta</Link>.
          </li>
          <li>Baja hasta el final de «Mi cuenta» y elige «Eliminar mi cuenta».</li>
          <li>Confirma con tu contraseña, o con Google o Apple si entras con ellos.</li>
        </ol>

        <h2 id="sin-acceso">Si ya no puedes entrar</h2>
        <p>
          Escribe a {correo} desde el correo de tu cuenta, con el asunto «Eliminar mi cuenta». Te
          pediremos confirmar que la cuenta es tuya y la eliminaremos en un máximo de 15 días
          hábiles.
        </p>

        <h2 id="que-se-borra">Qué se borra</h2>
        <ul>
          <li>Tu nombre, correo, teléfono y contraseña.</li>
          <li>El acceso con Google o Apple y todas tus sesiones abiertas.</li>
          <li>
            Tus favoritos, tu carrito, tus avisos de lista de espera y las notificaciones del
            teléfono.
          </li>
          <li>El texto de tus reseñas.</li>
          <li>Las reventas que tengas publicadas se retiran.</li>
        </ul>

        <h2 id="que-se-conserva">Qué se conserva y por qué</h2>
        <ul>
          <li>
            <strong>Las órdenes y los boletos</strong>, sin tu nombre ni tu correo: son la
            contabilidad del evento y del promotor.
          </li>
          <li>
            <strong>Las facturas (CFDI) que pediste</strong>: la ley fiscal obliga a conservarlas.
          </li>
          <li>
            <strong>Los registros de seguridad y prevención de fraude</strong>, sin tu correo.
          </li>
        </ul>

        <h2 id="boletos">Si tienes boletos de eventos que todavía no pasan</h2>
        <p>
          Antes de eliminar te avisamos cuáles son. Si sigues, esos boletos dejan de servir y no se
          reembolsan. Si quieres conservarlos, transfiérelos primero a otra persona desde «Mis
          boletos».
        </p>

        <p>
          La cuenta eliminada no se puede recuperar. Si después quieres volver, puedes crear una
          cuenta nueva con el mismo correo.
        </p>

        <div className={styles.footerLinks}>
          <Link href="/privacidad">Aviso de privacidad</Link>
          <Link href="/terminos">Términos y condiciones</Link>
          <Link href="/ayuda">Ayuda</Link>
        </div>
      </main>
    </>
  );
}
