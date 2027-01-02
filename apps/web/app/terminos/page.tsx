import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalDraftNotice } from '@/components/LegalDraftNotice';
import { Crumbs } from '@/components/Crumbs';
import { SiteHeader } from '@/components/SiteHeader';
import { hayDato, legal, pendientes, type ClaveLegal } from '@/lib/legal-datos';
import { fetchTenantCurrent } from '@/lib/tenant';
import styles from '../legal.module.scss';

export async function generateMetadata(): Promise<Metadata> {
  const tenant = await fetchTenantCurrent();
  return {
    title: `Términos y condiciones | ${tenant.name}`,
    description: `Términos de uso de ${tenant.name}, política de reembolsos y cambios, reventa oficial y transferencia de boletos.`,
  };
}

/*
 * La sección de reembolsos existe porque la Ley Federal de Protección al Consumidor exige que las condiciones de
 * cancelación, devolución y cambios estén publicadas y sean accesibles antes de pagar; por eso se enlaza desde el pie,
 * desde la ficha del evento y desde Ayuda. Los datos del operador salen de lib/legal-datos.ts.
 */
const CLAVES: ClaveLegal[] = [
  'razonSocial',
  'domicilio',
  'correoSoporte',
  'telefono',
  'horario',
  'diasReembolsoCancelacion',
  'diasReembolsoReprogramacion',
  'diasRespuesta',
  'cargoServicioCancelacion',
  'registroProfeco',
];
export default async function TerminosPage() {
  const tenant = await fetchTenantCurrent();
  const marca = tenant.name;
  return (
    <>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className={styles.page}>
        <Crumbs items={[{ label: 'Inicio', href: '/' }, { label: 'Términos y condiciones' }]} />
        <h1>Términos y condiciones</h1>
        <p className={styles.updated}>Última actualización: diciembre de 2026</p>

        <LegalDraftNotice className={styles.draftNotice} pendientes={pendientes(CLAVES)} />

        <nav className={styles.toc} aria-label="Contenido de los términos">
          <h2>En esta página</h2>
          <ul>
            <li>
              <a href="#servicio">Qué es {marca}</a>
            </li>
            <li>
              <a href="#compras">Compras y precios</a>
            </li>
            <li>
              <a href="#reembolsos">Reembolsos y cambios</a>
            </li>
            <li>
              <a href="#transferencia">Transferencia y reventa</a>
            </li>
            <li>
              <a href="#acceso">Acceso al evento</a>
            </li>
            <li>
              <a href="#cuentas">Cuentas</a>
            </li>
            <li>
              <a href="#contacto">Contacto y aclaraciones</a>
            </li>
          </ul>
        </nav>

        <h2 id="servicio">1. Qué es {marca}</h2>
        <p>
          {marca} es una plataforma de boletaje para promotores en México, operada por{' '}
          {legal('razonSocial')}. Vendemos boletos <strong>por cuenta y orden del promotor</strong>{' '}
          de cada evento: él define el precio, el aforo, las fechas y las condiciones de acceso, y
          es el responsable de que el espectáculo se realice. Al usar el sitio web, el panel de
          administración o la taquilla aceptas estos términos.
        </p>

        <h2 id="compras">2. Compras y precios</h2>
        <ul>
          <li>
            Los precios se muestran en pesos mexicanos (MXN) e incluyen los impuestos aplicables.
            Los cargos por servicio se desglosan antes de pagar.
          </li>
          <li>
            El pago se procesa a través de {legal('procesadorPago')}, con los medios que habilite
            cada evento.
          </li>
          <li>
            Al elegir asientos se reservan temporalmente durante el tiempo indicado en la página del
            evento. Si el pago no se completa en ese plazo, vuelven a estar disponibles.
          </li>
          <li>
            La compra queda confirmada cuando recibes la orden con los boletos y su código QR.
            Guarda ese comprobante.
          </li>
        </ul>

        <h2 id="reembolsos">3. Política de reembolsos y cambios</h2>
        <p>
          Salvo que el promotor establezca condiciones más amplias en la ficha del evento, aplica lo
          siguiente:
        </p>
        <h3>Cancelación del evento</h3>
        <p>
          Si el promotor cancela el evento, se reembolsa el{' '}
          <strong>100&nbsp;% del precio del boleto</strong>. El reembolso se realiza por el mismo
          medio de pago con el que compraste, sin que tengas que solicitarlo, dentro de los{' '}
          {legal('diasReembolsoCancelacion')} días hábiles siguientes al aviso de cancelación. El
          plazo real de abono depende de tu banco.
        </p>
        <h3>Reprogramación o cambio de sede</h3>
        <p>
          Si cambia la fecha, el horario o el recinto, tu boleto sigue siendo válido para la nueva
          función. Si no puedes asistir, tienes{' '}
          <strong>{legal('diasReembolsoReprogramacion')} días naturales desde el aviso</strong> para
          pedir el reembolso del precio del boleto.
        </p>
        <h3>Cancelación por parte de la persona compradora</h3>
        <p>
          Los boletos de espectáculos no son reembolsables por cambio de opinión, salvo que el
          promotor lo permita expresamente en la ficha del evento. Cuando el promotor lo autoriza,
          la condición se indica en la sección «Información importante» de la página del evento
          antes de pagar.
        </p>
        <h3>Errores de cobro</h3>
        <p>
          Si detectas un cargo duplicado o un cobro que no reconoces, escríbenos y lo revisamos; si
          procede, se devuelve el importe completo.
        </p>
        <h3>Cargos por servicio</h3>
        <p>Si el evento se cancela: {legal('cargoServicioCancelacion')}.</p>
        <h3>Cómo solicitar un reembolso</h3>
        <ol>
          <li>
            Entra a <Link href="/cuenta">Mi cuenta</Link> y localiza la orden.
          </li>
          <li>
            Escribe a {legal('correoSoporte')} con el número de orden y el motivo, o contáctanos por
            los medios de la sección de <a href="#contacto">contacto</a>.
          </li>
          <li>
            Recibirás respuesta en un máximo de {legal('diasRespuesta')} días hábiles con la
            resolución y, si procede, la fecha estimada del abono.
          </li>
        </ol>

        <h2 id="transferencia">4. Transferencia y reventa oficial</h2>
        <ul>
          <li>
            Puedes ceder un boleto desde tu cuenta cuando el evento lo permite. El boleto original
            se invalida y el destinatario recibe uno nuevo con su propio QR.
          </li>
          <li>
            La reventa oficial tiene un tope de precio respecto del valor original del boleto. Fuera
            de la plataforma no podemos garantizar la validez de un boleto.
          </li>
          <li>Los eventos marcados como no transferibles no admiten cesión ni reventa.</li>
        </ul>

        <h2 id="acceso">5. Acceso al evento</h2>
        <p>
          Presenta el código QR desde tu celular o impreso. Cada código se escanea una sola vez. El
          promotor y el recinto pueden negar el acceso por seguridad, por reglamento interno o por
          clasificación de edad; esas condiciones se indican en la página del evento.
        </p>

        <h2 id="cuentas">6. Cuentas</h2>
        <p>
          Eres responsable de mantener la confidencialidad de tu contraseña. Por seguridad, la
          sesión caduca automáticamente tras un periodo de inactividad y al cambiar los datos de tu
          cuenta; en ese caso solo tienes que volver a entrar. Puedes restablecer tu contraseña
          desde el <Link href="/login/forgot">enlace de recuperación</Link>. Puedes eliminar tu
          cuenta cuando quieras: <Link href="/eliminar-cuenta">así se hace</Link>.
        </p>

        <h2 id="contacto">7. Contacto y aclaraciones</h2>
        <div className={styles.dataBlock}>
          <p>
            <strong>Atención a clientes:</strong> {legal('correoSoporte')}
          </p>
          <p>
            <strong>Teléfono:</strong> {legal('telefono')} · {legal('horario')}
          </p>
          <p>
            <strong>Domicilio:</strong> {legal('domicilio')}
          </p>
        </div>
        <p>
          Si no quedas conforme con la respuesta, puedes acudir a la Procuraduría Federal del
          Consumidor (PROFECO).
          {hayDato('registroProfeco')
            ? ` Registro del contrato de adhesión: ${legal('registroProfeco')}.`
            : ''}
        </p>

        <div className={styles.footerLinks}>
          <Link href="/privacidad">Aviso de privacidad</Link>
          <Link href="/privacidad#arco">Derechos ARCO</Link>
          <Link href="/ayuda">Ayuda</Link>
        </div>
      </main>
    </>
  );
}
