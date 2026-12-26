'use client';

import '@boletera/ui/src/styles/v4.scss';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { ModuleIcon, V4Avatar, V4Logo, V4Root, V4Segmented, type V4Theme } from '@boletera/ui';
import { TOKEN_WARN_MINUTES } from '@/lib/auth';
import { HotkeyBar } from '../HotkeyBar';
import type { OpsStatus } from '../NetStatus';
import type { Hotkey } from '@/lib/hotkeys';
import { Glifo } from './Glifos';
import { IconoV5 } from './IconoV5';
import { ICONO_MENU } from './iconos';

const TABS = [
  { href: '/venta', label: 'Vender', icono: 'vender' as const },
  { href: '/willcall', label: 'Entregar', icono: 'entregar' as const },
  { href: '/buscar', label: 'Buscar', icono: 'buscar' as const },
  { href: '/corte', label: 'Corte', icono: 'corte' as const },
] as const;
import type { ShiftInfo } from './shift-context';
import { TEMA_KEY } from './tema-key';
import s from './ShellV5.module.scss';

/**
 * Tema de la venta: oscuro por omisión desde la maqueta aprobada del 24-12 (taquilla.html: sala negra con el plano al
 * frente). Quien eligió «Clara» en esta caja la conserva.
 */
function useTema() {
  const [tema, setTema] = useState<V4Theme>('dark');
  useEffect(() => {
    try {
      if (window.localStorage.getItem(TEMA_KEY) === 'light') setTema('light');
    } catch {
      /* sin almacenamiento: vale solo en esta pestaña */
    }
  }, []);
  const elegir = (next: V4Theme) => {
    setTema(next);
    try {
      window.localStorage.setItem(TEMA_KEY, next);
    } catch {
      /* idem */
    }
  };
  return { tema, elegir };
}

export type MenuItemV5 = {
  href: string;
  label: string;
  keys: string;
  icon: keyof typeof ICONO_MENU;
};

export type HintV5 = { keys: string[]; label: string; range?: boolean };

/** La función que se vende, arriba a la izquierda (maqueta 24-12): tocarla abre la lista para cambiarla. */
export type EventoBarraV5 = {
  titulo: string;
  detalle: string;
  lugar?: string;
  onCambiar: () => void;
};

export type ShellV5Props = {
  /** Matiz del arte del evento en pantalla (0–359); null = el respaldo de la pantalla. */
  eventHue: number | null;
  title: string;
  terminalLabel: string;
  orgName: string;
  cashierName: string;
  roleLabel: string;
  shift: ShiftInfo;
  hasSession: boolean;
  status: OpsStatus;
  isDoorRole: boolean;
  /** Si esta cuenta puede abrir esa pantalla: lo que no es suyo no sale en la barra ni en las pestañas. */
  abre: (href: string) => boolean;
  pathname: string;
  menu: MenuItemV5[];
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
  hotkeys: Hotkey[];
  hotkeysEnabled: boolean;
  hints: HintV5[];
  footNote?: string;
  /** Con función elegida, su píldora sustituye al nombre de la taquilla en la barra. */
  evento?: EventoBarraV5 | null;
  children: ReactNode;
  overlay?: ReactNode;
};

function initials(name: string): string {
  const parts = name
    .replace(/@.*$/, '')
    .split(/[\s._-]+/)
    .filter(Boolean);
  const letters =
    (parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '');
  return (letters || '·').toUpperCase();
}

/**
 * Marco de la taquilla v5 (maqueta `taquilla-venta-1536.png`): barra superior con logo, caja, búsqueda, turno,
 * corte y usuario; el contenido; y la barra de atajos. Solo cambia la presentación: los atajos, el guardia de
 * rol, la paleta y el resumen del turno siguen siendo los de `PosShell`.
 */
export function ShellV5({
  eventHue,
  title,
  terminalLabel,
  orgName,
  cashierName,
  roleLabel,
  abre,
  shift,
  hasSession,
  status,
  isDoorRole,
  pathname,
  menu,
  menuOpen,
  setMenuOpen,
  hotkeys,
  hotkeysEnabled,
  hints: _hints,
  footNote: _footNote,
  evento,
  children,
  overlay,
}: ShellV5Props) {
  const { tema, elegir } = useTema();
  const pending = status.pendingSales + status.pendingScans;
  const warnToken =
    status.tokenMinutesLeft != null && status.tokenMinutesLeft <= TOKEN_WARN_MINUTES;
  const review = status.reviewSales;
  const offlineNote = !status.online || pending > 0 || review > 0 || status.conflicts > 0;
  const estadoTxt = !status.online
    ? `Sin red${pending > 0 ? ` · ${pending} por subir` : ''}${review > 0 ? ` · ${review} por revisar` : ''}`
    : pending > 0
      ? `${pending} por subir${review > 0 ? ` · ${review} por revisar` : ''}`
      : review > 0
        ? `${review} por revisar`
        : status.conflicts > 0
          ? `${status.conflicts} conflictos`
          : `Sesión ${status.tokenMinutesLeft} min`;

  let turno: { tone: 'ok' | 'warn' | 'bad'; text: string; sub: string | null; corto?: string };
  if (!hasSession) turno = { tone: 'bad', text: 'Sin turno', sub: null };
  else if (shift.stale)
    turno = {
      tone: 'warn',
      text: 'Turno de otro día',
      sub: shift.openedLabel,
      // En teléfono y tableta vertical el aviso largo encimaba la función: ahí dice solo de cuándo es.
      corto: shift.openedLabel?.startsWith('ayer')
        ? 'Turno de ayer'
        : `Turno ${shift.openedLabel?.split(' · ')[0] ?? 'anterior'}`,
    };
  else turno = { tone: 'ok', text: 'Turno abierto', sub: shift.openedLabel };

  return (
    <V4Root theme={tema} eventHue={eventHue} className={s.app}>
      <header className={s.top}>
        <Link
          href={isDoorRole ? '/acceso' : '/venta'}
          className={s.brand}
          aria-label={isDoorRole ? 'Black Ticket, puerta' : 'Black Ticket, venta'}
        >
          <V4Logo size={19} className={s.marca} />
        </Link>
        {evento ? (
          <button
            type="button"
            className={s.evt}
            onClick={evento.onCambiar}
            title={`${[evento.titulo, evento.detalle, evento.lugar].filter(Boolean).join(' · ')}. Tocar para cambiar de función`}
          >
            <b>{evento.titulo}</b>
            <span>{evento.detalle}</span>
            {evento.lugar ? <span className={s.evtLugar}>{evento.lugar}</span> : null}
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="m6 9 6 6 6-6"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className={s.srOnly}>Cambiar de función</span>
          </button>
        ) : isDoorRole ? (
          <>
            <span className={s.sep} aria-hidden="true" />
            <div className={s.where}>
              <b title={`Taquilla · ${orgName || 'Black Ticket'}`}>
                Taquilla · {orgName || 'Black Ticket'}
              </b>
              <span title={terminalLabel}>{terminalLabel}</span>
            </div>
          </>
        ) : (
          // Fuera de la venta (entregar, buscar, corte): la vuelta a vender es lo primero de la barra (revisión 24-12).
          <Link
            href="/venta"
            className={`${s.find} ${s.findCorto} ${s.vender}`}
            title="Volver a vender"
          >
            <Glifo nombre="vender" size={22} />
            <span>Vender</span>
          </Link>
        )}
        {isDoorRole || !abre('/buscar') ? null : (
          <Link
            href="/buscar"
            className={`${s.find} ${s.findCorto} ${pathname === '/buscar' ? s.findOn : ''}`}
            aria-current={pathname === '/buscar' ? 'page' : undefined}
            title="Buscar (F3)"
          >
            <Glifo nombre="buscar" size={22} />
            <span>Buscar</span>
            <kbd aria-hidden="true">F3</kbd>
          </Link>
        )}
        {isDoorRole || !abre('/willcall') ? null : (
          // Tareas diarias a un clic (maqueta 24-12): buscar, entregar y corte en la barra.
          <Link
            href="/willcall"
            className={`${s.find} ${s.findCorto} ${pathname === '/willcall' ? s.findOn : ''}`}
            aria-current={pathname === '/willcall' ? 'page' : undefined}
            title="Entregar (F4)"
          >
            <Glifo nombre="entregar" size={22} />
            <span>Entregar</span>
            <kbd aria-hidden="true">F4</kbd>
          </Link>
        )}
        <div className={s.right}>
          {offlineNote || warnToken ? (
            <span
              className={status.online && !warnToken ? s.chipWarn : s.chipBad}
              role="status"
              title="Estado de la red y de lo pendiente por subir"
            >
              {(status.pendingSales > 0 || review > 0) && !isDoorRole ? (
                // Lleva a la lista de ventas sin registrar (Corte → Por revisar).
                <Link href="/corte#por-revisar" className={s.chipLiga}>
                  {estadoTxt}
                </Link>
              ) : (
                estadoTxt
              )}
            </span>
          ) : null}
          {isDoorRole ? null : (
            <>
              <Link
                href="/corte"
                className={`${s.cut} ${pathname === '/corte' ? s.findOn : ''}`}
                aria-current={pathname === '/corte' ? 'page' : undefined}
              >
                <Glifo nombre="corte" size={22} />
                Corte<span className={s.cutMas}> de caja</span>
              </Link>
              {turno.tone === 'ok' ? (
                status.online ? (
                  <span className={s.enLinea} role="status">
                    <i aria-hidden="true" />
                    <span>En línea</span>
                  </span>
                ) : null
              ) : (
                <Link
                  href="/corte"
                  className={turno.tone === 'warn' ? s.shiftWarn : s.shiftBad}
                  aria-live="polite"
                >
                  <span className={s.shiftDot} aria-hidden="true" />
                  {turno.corto ? (
                    <>
                      <span className={s.turnoLargo}>{turno.text}</span>
                      <span className={s.turnoCorto}>{turno.corto}</span>
                    </>
                  ) : (
                    turno.text
                  )}
                  {turno.sub ? <span className={s.shiftAt}> · {turno.sub}</span> : null}
                </Link>
              )}
            </>
          )}
          {isDoorRole ? null : (
            <div className={s.menuWrap}>
              <button
                type="button"
                className={s.seller}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen(!menuOpen)}
                title={cashierName}
              >
                <V4Avatar initials={initials(cashierName)} size={44} />
                <span className={s.sellerText}>
                  <b>{cashierName}</b>
                  <span>{roleLabel}</span>
                </span>
                <span className={s.caja}>
                  {terminalLabel}
                  {turno.tone === 'ok' ? (
                    <span className={s.cajaTurno}> · {turno.text}</span>
                  ) : null}
                </span>
              </button>
              {menuOpen ? (
                <>
                  <button
                    type="button"
                    className={s.scrim}
                    aria-label="Cerrar menú"
                    onClick={() => setMenuOpen(false)}
                  />
                  <nav className={s.menu} aria-label="Pantallas de la taquilla">
                    <ul>
                      {menu.map((item) => (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            className={pathname === item.href ? s.itemOn : s.item}
                            aria-current={pathname === item.href ? 'page' : undefined}
                          >
                            <IconoV5 id={ICONO_MENU[item.icon]} size={30} />
                            <span className={s.itemTx}>{item.label}</span>
                            {item.keys ? <kbd>{item.keys}</kbd> : null}
                          </Link>
                        </li>
                      ))}
                      <li>
                        <Link
                          href="/plano"
                          className={pathname === '/plano' ? s.itemOn : s.item}
                          aria-current={pathname === '/plano' ? 'page' : undefined}
                        >
                          <ModuleIcon id="recintos" size={30} />
                          <span className={s.itemTx}>Plano de apartados</span>
                        </Link>
                      </li>
                    </ul>
                    <button
                      type="button"
                      className={`${s.item} ${s.atajos}`}
                      onClick={() => {
                        setMenuOpen(false);
                        // Tras cerrar el menú (los atajos se apagan con él abierto).
                        window.setTimeout(
                          () => window.dispatchEvent(new KeyboardEvent('keydown', { key: '?' })),
                          60
                        );
                      }}
                    >
                      <IconoV5 id={ICONO_MENU.atajos} size={30} />
                      <span className={s.itemTx}>Atajos de teclado</span>
                      <kbd>?</kbd>
                    </button>
                    <div className={s.menuFoot}>
                      <span>Apariencia</span>
                      <V4Segmented<V4Theme>
                        label="Apariencia"
                        value={tema}
                        onChange={elegir}
                        options={[
                          {
                            value: 'light',
                            ariaLabel: 'Clara',
                            label: (
                              <span className={s.seg}>
                                <Glifo nombre="sol" size={16} /> Clara
                              </span>
                            ),
                          },
                          {
                            value: 'dark',
                            ariaLabel: 'Oscura',
                            label: (
                              <span className={s.seg}>
                                <Glifo nombre="luna" size={16} /> Oscura
                              </span>
                            ),
                          },
                        ]}
                      />
                    </div>
                  </nav>
                </>
              ) : null}
            </div>
          )}
        </div>
      </header>

      {!isDoorRole && turno.tone === 'warn' ? (
        // Teléfono: el aviso no cabe en la barra junto a la función; va en su propio renglón.
        <Link href="/corte" className={s.turnoAviso}>
          <span className={s.shiftDot} aria-hidden="true" />
          <span>
            {turno.text}
            {turno.sub ? ` · ${turno.sub}` : ''}
          </span>
          <b>Ir al corte ›</b>
        </Link>
      ) : null}

      <div className={s.body}>
        <h1 className={s.srOnly}>{title}</h1>
        {children}
      </div>

      {isDoorRole ? null : (
        // Teléfono: las cuatro tareas de la caja abajo, al alcance del pulgar (en pantallas grandes van arriba).
        <nav className={s.tabs} aria-label="Secciones de la caja">
          {TABS.filter((t) => abre(t.href)).map((t) => (
            <Link
              key={t.href}
              href={t.href}
              className={s.tab}
              aria-current={pathname === t.href ? 'page' : undefined}
            >
              <Glifo nombre={t.icono} size={24} />
              <span>{t.label}</span>
            </Link>
          ))}
        </nav>
      )}

      {/* Sin barra de atajos abajo (maqueta 24-12): cada botón ya dice su tecla y la hoja completa se abre con «?»
          o desde el menú de la caja. */}
      <HotkeyBar hotkeys={hotkeys} enabled={hotkeysEnabled && !menuOpen} boton={false} />
      {overlay}
    </V4Root>
  );
}
