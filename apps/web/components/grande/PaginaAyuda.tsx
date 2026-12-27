// Ayuda en la tienda en grande: lo que más se busca a un toque, los temas y a quién acudir.

import Link from 'next/link';
import { TemasAyuda } from '@/components/TemasAyuda';
import { DATOS_LEGALES } from '@/lib/legal-datos';
import { PaginaGrande } from './CabezaGrande';
import { Ico, type NombreIcono } from './iconos';
import { Migas } from './ListaEventos';

const ATAJOS: { icono: NombreIcono; titulo: string; texto: string; href: string }[] = [
  { icono: 'boleto', titulo: 'Mis boletos', texto: 'Ver, descargar o transferir', href: '/cuenta' },
  {
    icono: 'persona',
    titulo: 'No puedo entrar',
    texto: 'Recuperar mi contraseña',
    href: '/login/forgot',
  },
  {
    icono: 'cal',
    titulo: 'Cambió mi evento',
    texto: 'Reembolsos y nuevas fechas',
    href: '/terminos#reembolsos',
  },
  {
    icono: 'pin',
    titulo: 'Comprar en persona',
    texto: 'Taquillas y puntos de venta',
    href: '/puntos-de-venta',
  },
];

export function PaginaAyuda() {
  const correo = DATOS_LEGALES.correoSoporte.valor;
  const telefono = DATOS_LEGALES.telefono.valor;
  const horario = DATOS_LEGALES.horario.valor;
  return (
    <PaginaGrande>
      <section className="l-busq l-indice w">
        <Migas partes={[{ texto: 'Ayuda' }]} />
        <h1>¿En qué te ayudamos?</h1>
        <ul className="l-atajos">
          {ATAJOS.map((a) => (
            <li key={a.href}>
              <Link href={a.href} prefetch={false}>
                <Ico id={a.icono} />
                <span>
                  <b>{a.titulo}</b>
                  <small>{a.texto}</small>
                </span>
                <Ico id="flecha" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <section className="sec w">
        <div className="l-ayuda">
          <div>
            <div className="l-temas">
              <TemasAyuda />
            </div>
            <p className="l-legales">
              <Link href="/terminos">Términos y condiciones</Link>
              <Link href="/privacidad">Aviso de privacidad</Link>
              <Link href="/eliminar-cuenta">Eliminar mi cuenta</Link>
            </p>
          </div>
          <aside className="l-contacto" aria-labelledby="contacto-t">
            <h2 id="contacto-t">¿No está aquí tu respuesta?</h2>
            {correo || telefono ? (
              <>
                <p>
                  Escríbenos o llámanos con tu número de orden a la mano.
                  {horario ? ` Atendemos ${horario}.` : ''}
                </p>
                {correo ? (
                  <a className="btn btn-oro" href={`mailto:${correo}`}>
                    <Ico id="correo" />
                    {correo}
                  </a>
                ) : null}
                {telefono ? (
                  <a className="btn btn-linea" href={`tel:${telefono.replace(/[^+\d]/g, '')}`}>
                    <Ico id="telefono" />
                    {telefono}
                  </a>
                ) : null}
              </>
            ) : (
              <>
                <p>
                  Acude a un punto de venta con tu número de orden: ahí revisan tu compra contigo.
                </p>
                <Link className="btn btn-oro" href="/puntos-de-venta">
                  Ver puntos de venta
                </Link>
              </>
            )}
          </aside>
        </div>
      </section>
    </PaginaGrande>
  );
}
