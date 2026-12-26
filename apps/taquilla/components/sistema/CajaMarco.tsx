'use client';

/**
 * Lo común de las pantallas de la caja con el sistema único: la barra Vender · Entregar · Buscar · Puerta · Corte,
 * la persona con la hoja «Más» y los datos que antes pintaba la barra de arriba (turno, red e impresora).
 */
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { Cabecera, Estado, Glifo, Marco, useTema, type ItemNav } from '@boletera/ui/src/sistema';
import { useOpsStatus } from '@/components/NetStatus';
import { useShift, type ShiftInfo } from '@/components/v5/shift-context';
import { getTaquillaUser, getTerminalLabel } from '@/lib/auth';
import { puedeAbrir, useModulos } from '@/lib/modulos';
import { getLastReceipt, printReceipt } from '@/lib/pos';
import { connectSerialPrinter, getSerialPort, isSerialSupported } from '@/lib/thermal';
import type { Caja } from './comunes';
import './venta-sistema.scss';

const DESTINOS: readonly ItemNav[] = [
  { href: '/venta', texto: 'Vender', glifo: 'ticket' },
  { href: '/willcall', texto: 'Entregar', glifo: 'package' },
  { href: '/buscar', texto: 'Buscar', glifo: 'magnifying-glass' },
  { href: '/acceso', texto: 'Puerta', glifo: 'door-open' },
  { href: '/corte', texto: 'Corte', glifo: 'calculator' },
];

export type Destino = '/venta' | '/willcall' | '/buscar' | '/acceso' | '/corte';

export function iniciales(nombre: string): string {
  const partes = nombre
    .replace(/@.*$/, '')
    .split(/[\s._-]+/)
    .filter(Boolean);
  return (
    (partes[0]?.[0] ?? '') + (partes.length > 1 ? (partes[partes.length - 1]?.[0] ?? '') : '')
  ).toUpperCase();
}

const SIN_LEER: ShiftInfo = { summary: null, openedLabel: null, stale: false, abierto: false };

/** Datos de la caja que hoy pinta la barra de arriba: quién, dónde, turno, red e impresora. */
export function useCaja(): Caja {
  // La pantalla llega aparte y se hidrata cuando la barra ya leyó el turno: la primera pintada usa lo mismo que el
  // servidor, o React la tira entera y la vuelve a armar.
  const compartido = useShift();
  const [montado, setMontado] = useState(false);
  useEffect(() => setMontado(true), []);
  const turno = montado ? compartido : SIN_LEER;
  const red = useOpsStatus();
  const [quien, setQuien] = useState({ terminal: '', nombre: 'Cajero', corto: 'Cajero' });
  const [impresora, setImpresora] = useState(false);

  useEffect(() => {
    const u = getTaquillaUser();
    const nombre = u ? [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email : 'Cajero';
    const corto = u?.firstName
      ? [u.firstName, u.lastName ? `${u.lastName.charAt(0)}.` : ''].filter(Boolean).join(' ')
      : nombre;
    setQuien({ terminal: getTerminalLabel(), nombre, corto });
    setImpresora(Boolean(getSerialPort()));
  }, []);

  return {
    ...quien,
    turno,
    red,
    impresora,
    conectarImpresora: isSerialSupportedSeguro()
      ? () => void connectSerialPrinter().then((ok) => setImpresora(ok))
      : null,
  };
}

function isSerialSupportedSeguro(): boolean {
  return typeof window !== 'undefined' && isSerialSupported();
}

/** Lo que hoy vive en el menú de la caja: sin esto, esas pantallas se quedaban sin entrada. */
function Mas({
  caja,
  soloPuerta,
  tema,
  onTema,
  onCerrar,
}: {
  caja: Caja;
  /** Quien solo escanea: sin ventas, cortesías ni ajustes de caja. */
  soloPuerta: boolean;
  tema: 'claro' | 'oscuro';
  onTema: () => void;
  onCerrar: () => void;
}) {
  useEffect(() => {
    // Con la hoja abierta las teclas de la venta no corren (un Enter aquí no debe cobrar).
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Tab') return;
      e.stopPropagation();
      if (e.key === 'Escape') onCerrar();
    };
    window.addEventListener('keydown', tecla, true);
    return () => window.removeEventListener('keydown', tecla, true);
  }, [onCerrar]);

  const ultimo = () => {
    const r = getLastReceipt();
    if (r) void printReceipt(r, { reimpresion: true });
    onCerrar();
  };

  return (
    <div className="velo" onClick={onCerrar}>
      <section
        className="card hoja-mas"
        role="dialog"
        aria-modal="true"
        aria-label="Más opciones de la caja"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="enc">
          <div>
            <h2>{caja.nombre}</h2>
            <p className="sub">{caja.terminal}</p>
          </div>
          <button type="button" className="circ" aria-label="Cerrar" onClick={onCerrar} autoFocus>
            <Glifo nombre="x" peso="bold" tam={20} />
          </button>
        </div>
        <ul>
          {soloPuerta ? null : (
            <>
              <li>
                <Link href="/plano" className="fila">
                  <span className="op-i">
                    <Glifo nombre="squares-four" />
                  </span>
                  <span className="tx">
                    <b className="tt">Plano de apartados</b>
                  </span>
                </Link>
              </li>
              <li>
                <Link href="/venta?comp=1" className="fila" onClick={onCerrar}>
                  <span className="op-i">
                    <Glifo nombre="lock-simple" />
                  </span>
                  <span className="tx">
                    <b className="tt">Cortesía</b>
                    <span>Pide PIN de supervisor</span>
                  </span>
                </Link>
              </li>
              <li>
                <button type="button" className="fila" onClick={ultimo}>
                  <span className="op-i">
                    <Glifo nombre="receipt" />
                  </span>
                  <span className="tx">
                    <b className="tt">Reimprimir el último</b>
                    <span>F7</span>
                  </span>
                </button>
              </li>
              {caja.conectarImpresora ? (
                <li>
                  <button type="button" className="fila" onClick={caja.conectarImpresora}>
                    <span className="op-i">
                      <Glifo nombre={caja.impresora ? 'check-circle' : 'qr-code'} />
                    </span>
                    <span className="tx">
                      <b className="tt">Conectar impresora</b>
                      <span>{caja.impresora ? 'Conectada' : 'Sin impresora térmica'}</span>
                    </span>
                  </button>
                </li>
              ) : null}
              <li>
                <Link href="/soporte" className="fila">
                  <span className="op-i">
                    <Glifo nombre="user-circle" />
                  </span>
                  <span className="tx">
                    <b className="tt">Soporte</b>
                  </span>
                </Link>
              </li>
              <li>
                <Link href="/ajustes" className="fila">
                  <span className="op-i">
                    <Glifo nombre="gear" />
                  </span>
                  <span className="tx">
                    <b className="tt">Ajustes</b>
                  </span>
                </Link>
              </li>
            </>
          )}
          <li>
            <button type="button" className="fila" onClick={onTema}>
              <span className="op-i">
                <Glifo nombre={tema === 'claro' ? 'moon' : 'sun'} />
              </span>
              <span className="tx">
                <b className="tt">{tema === 'claro' ? 'Tema oscuro' : 'Tema claro'}</b>
              </span>
            </button>
          </li>
          <li className="solo-teclado">
            <button
              type="button"
              className="fila"
              onClick={() => {
                onCerrar();
                window.setTimeout(
                  () => window.dispatchEvent(new KeyboardEvent('keydown', { key: '?' })),
                  60
                );
              }}
            >
              <span className="op-i">?</span>
              <span className="tx">
                <b className="tt">Atajos de teclado</b>
              </span>
            </button>
          </li>
        </ul>
      </section>
    </div>
  );
}

/** El armazón de las pantallas de la caja. `children` recibe los datos de la caja y abre la hoja «Más». */
export function CajaMarco({
  activo,
  clase,
  matiz = null,
  sinBarra = false,
  pie,
  children,
}: {
  activo: Destino;
  clase: string;
  matiz?: number | null;
  sinBarra?: boolean;
  pie?: ReactNode;
  children: (caja: Caja, abrirMas: () => void) => ReactNode;
}) {
  const caja = useCaja();
  const { tema, cambiar } = useTema();
  const [mas, setMas] = useState(false);
  const abrirMas = () => setMas(true);
  // Cada cuenta ve solo sus módulos (quien solo escanea no tiene venta, cortesías ni ajustes de caja).
  const [role, setRole] = useState<string | null>(null);
  useEffect(() => setRole(getTaquillaUser()?.role ?? ''), []);
  const modulos = useModulos(role);
  const abre = (href: string) => !modulos || puedeAbrir(href, modulos);
  const soloPuerta = !abre('/venta');
  // Quien llega por la dirección a una pantalla que no es suya la encuentra cerrada (la puerta pinta lo suyo).
  const cerrada =
    activo === '/acceso' || abre(activo) ? null : DESTINOS.find((d) => d.href === activo);
  return (
    <Marco
      tema={tema}
      items={DESTINOS.filter((d) => abre(d.href)).map((d) => ({ ...d, activo: d.href === activo }))}
      persona={{
        iniciales: iniciales(caja.nombre) || 'C',
        nombre: caja.corto,
        puesto: caja.terminal,
        alTocar: abrirMas,
      }}
      Link={Link}
      clase={`caja ${clase}`}
      matiz={matiz}
      sinBarra={sinBarra}
      pie={
        <>
          {pie}
          {mas ? (
            <Mas
              caja={caja}
              soloPuerta={soloPuerta}
              tema={tema}
              onTema={cambiar}
              onCerrar={() => setMas(false)}
            />
          ) : null}
        </>
      }
    >
      {cerrada ? (
        <>
          <Cabecera titulo={cerrada.texto} />
          <Estado glifo="lock-simple" titulo="Tu perfil no ve órdenes ni compradores">
            Pídelo en la ventanilla a quien atiende la taquilla o a un administrador.
          </Estado>
        </>
      ) : (
        children(caja, abrirMas)
      )}
    </Marco>
  );
}
