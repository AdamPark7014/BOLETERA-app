import type { Metadata } from 'next';
import Link from 'next/link';
import { Crumbs } from '@/components/Crumbs';
import { SiteHeader } from '@/components/SiteHeader';
import { fetchTenantCurrent } from '@/lib/tenant';
import styles from '../legal.module.scss';

export async function generateMetadata(): Promise<Metadata> {
  const tenant = await fetchTenantCurrent();
  return {
    title: `Ayuda | ${tenant.name}`,
    description:
      'Cómo comprar boletos, entrar al evento, transferir entradas, pedir factura y solicitar un reembolso.',
  };
}

export default function AyudaPage() {
  return (
    <>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className={styles.page}>
        <Crumbs items={[{ label: 'Cartelera', href: '/' }, { label: 'Ayuda' }]} />
        <h1>Ayuda</h1>
        <div className={styles.temas}>
          <details id="comprar" name="ayuda">
            <summary>
              <h2>Comprar boletos</h2>
            </summary>
            <p>
              Elige un evento, selecciona asientos o zona y completa el pago con Banorte (tarjeta,
              SPEI u OXXO, según lo que habilite el evento). Al confirmar verás la orden y podrás
              descargar el PDF con el código QR.
            </p>
            <p>
              Los asientos se reservan solo unos minutos mientras pagas. Si se agota el tiempo,
              vuelven a quedar disponibles para otras personas y tendrás que elegirlos de nuevo.
            </p>
          </details>
          <details id="acceso" name="ayuda">
            <summary>
              <h2>Entrar al evento</h2>
            </summary>
            <p>
              Presenta el código QR desde el celular o impreso desde el PDF. El personal del recinto
              lo escanea en la entrada. Cada código sirve una sola vez. Llega con el brillo de la
              pantalla alto y, si hay mala señal, abre tus boletos antes de llegar.
            </p>
          </details>
          <details id="cuenta" name="ayuda">
            <summary>
              <h2>Mi cuenta y sesión</h2>
            </summary>
            <ul>
              <li>
                <Link href="/cuenta">Ver mis órdenes, boletos y transferencias</Link>
              </li>
              <li>
                <Link href="/login/forgot">Recuperar mi contraseña</Link>
              </li>
              <li>
                <Link href="/cuenta">Solicitar factura CFDI (entorno de pruebas)</Link>
              </li>
            </ul>
            <p>
              Por seguridad la sesión caduca sola tras un rato de inactividad y cuando cambian los
              datos de tu cuenta. Si te pasa, solo vuelve a entrar: los boletos que ya compraste
              siguen en tu cuenta y en tu correo.
            </p>
          </details>
          <details id="reembolsos" name="ayuda">
            <summary>
              <h2>Reembolsos y cambios</h2>
            </summary>
            <p>
              Si el evento se cancela, el reembolso es del 100 % y se hace por el mismo medio de
              pago, sin que tengas que pedirlo. Si se reprograma, tu boleto sigue siendo válido y
              puedes pedir la devolución dentro del plazo publicado.
            </p>
            <p>
              Las condiciones completas, con plazos y el procedimiento paso a paso, están en la{' '}
              <Link href="/terminos#reembolsos">política de reembolsos y cambios</Link>.
            </p>
          </details>
          <details id="organizadores" name="ayuda">
            <summary>
              <h2>Organizadores</h2>
            </summary>
            <p>
              Desde el panel de administración puedes crear eventos, revisar órdenes y tramitar
              reembolsos. Taquilla está pensada para la venta presencial en el recinto.
            </p>
          </details>
        </div>

        <div className={`${styles.footerLinks} ${styles.filas}`}>
          <Link href="/terminos">Términos y condiciones</Link>
          <Link href="/privacidad">Aviso de privacidad</Link>
          <Link href="/eliminar-cuenta" className={styles.peligro}>
            Eliminar mi cuenta
          </Link>
        </div>
      </main>
    </>
  );
}
