'use client';

import { dayKey, formatDayMonth, formatTime as uiTime } from '@boletera/ui';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BrandLogo, formatTicketAmount } from '@boletera/ui';
import { getOrgName, getTerminalLabel, getTaquillaToken, getTaquillaUser } from '@/lib/auth';
import { connectSerialPrinter } from '@/lib/thermal';
import {
  fetchSessionSummary,
  getLastReceipt,
  getSessionId,
  printReceipt,
  type SessionSummary,
} from '@/lib/pos';
import { useHotkeys, type Hotkey } from '@/lib/hotkeys';
import { puedeAbrir, useModulos } from '@/lib/modulos';
import { HotkeyBar } from './HotkeyBar';
import { NetStatus, useOpsStatus } from './NetStatus';
import styles from './PosShell.module.scss';
import { IconTile } from './Glyph';
import { ShellV5, type EventoBarraV5, type HintV5, type MenuItemV5 } from './v5/ShellV5';
import { ShiftContext, type ShiftInfo } from './v5/shift-context';

// Cada pantalla con su icono y su color (16-12: el menú era una lista gris de textos).
const NAV_ITEMS = [
  { href: '/venta', label: 'Venta', keys: 'F1', glyph: 'ticket', tone: 'gold' },
  { href: '/willcall', label: 'Entregar boletos', keys: 'F4', glyph: 'handoff', tone: 'violet' },
  { href: '/buscar', label: 'Buscar boleto', keys: 'F3', glyph: 'search', tone: 'blue' },
  { href: '/acceso', label: 'Puerta', keys: 'F6', glyph: 'door', tone: 'teal' },
  { href: '/corte', label: 'Corte de caja', keys: 'F12', glyph: 'register', tone: 'green' },
  { href: '/soporte', label: 'Soporte', keys: '', glyph: 'sparkle', tone: 'amber' },
  { href: '/ajustes', label: 'Ajustes', keys: '', glyph: 'settings', tone: 'slate' },
] as const;

/** Mismas pantallas del menú, con la llave de su icono v5 (los iconos viven en `v5/iconos.ts`). */
const MENU_V5: MenuItemV5[] = [
  { href: '/venta', label: 'Venta', keys: 'F1', icon: 'venta' },
  { href: '/willcall', label: 'Entregar boletos', keys: 'F4', icon: 'willcall' },
  { href: '/buscar', label: 'Buscar boleto', keys: 'F3', icon: 'buscar' },
  { href: '/acceso', label: 'Puerta', keys: 'F6', icon: 'acceso' },
  { href: '/corte', label: 'Corte de caja', keys: 'F12', icon: 'corte' },
  { href: '/soporte', label: 'Soporte', keys: '', icon: 'soporte' },
  { href: '/ajustes', label: 'Ajustes', keys: '', icon: 'ajustes' },
];

const ROLE_LABEL: Record<string, string> = {
  ADMIN: 'Administrador',
  SUPER_ADMIN: 'Administrador',
  VENUE_MANAGER: 'Gerente',
  SCANNER: 'Puerta',
};

/** «11:22» si el turno abrió hoy; «ayer 11:22» o «11 dic · 11:22» si abrió otro día (zona de México). */
function openedLabel(startTime: string): string {
  const d = new Date(startTime);
  const key = dayKey(d);
  if (!key) return '';
  const now = new Date();
  if (key === dayKey(now)) return uiTime(d);
  if (key === dayKey(new Date(now.getTime() - 24 * 60 * 60 * 1000))) return `ayer ${uiTime(d)}`;
  return `${formatDayMonth(d)} · ${uiTime(d)}`;
}

type PaletteItem = {
  label: string;
  keys: string;
  run: () => void;
};

/**
 * Marco de la ventanilla. Barra de tinta, wordmark en hueso, terminal y cajero
 * en mono. La paleta (Ctrl+K) guarda lo que no es el camino de la venta.
 */
export function PosShell({
  title,
  eyebrow,
  backHref = '/venta',
  children,
  wide = false,
  size,
  hotkeys = [],
  /** `false` cuando la pantalla ya usa Escape para retroceder de paso. */
  escapeGoesBack = true,
  /** `false` mientras hay un diálogo modal encima (PIN, reautenticación). */
  hotkeysEnabled = true,
  headerExtra,
  headerAside,
  fill = false,
  door = false,
  whoMain,
  whoSub,
  variant,
  eventHue = null,
  hints = [],
  footNote,
  evento,
}: {
  title: string;
  eyebrow?: string;
  backHref?: string;
  children: React.ReactNode;
  wide?: boolean;
  size?: 'sm' | 'md' | 'wide';
  hotkeys?: Hotkey[];
  escapeGoesBack?: boolean;
  hotkeysEnabled?: boolean;
  headerExtra?: React.ReactNode;
  /** A la derecha del título, alineado al pie de la misma línea (buscador de funciones). */
  headerAside?: React.ReactNode;
  /** Pantalla de trabajo a alto completo (venta): sin título y sin desplazar la página. */
  fill?: boolean;
  /** Puerta de acceso: sin ventas del turno ni botones de caja. */
  door?: boolean;
  whoMain?: string;
  whoSub?: string;
  /** `v5`: marco nuevo de la venta (maqueta 21-12). Sin ella, el marco de siempre de las pantallas en pausa.
   *  `sistema`: la pantalla trae su propio armazón (sistema único); aquí quedan atajos, paleta y turno. */
  variant?: 'v5' | 'sistema';
  /** Solo v5: matiz del arte del evento (0–359). */
  eventHue?: number | null;
  /** Solo v5: atajos de la barra inferior. */
  hints?: HintV5[];
  footNote?: string;
  /** Solo v5: la función que se vende, como píldora en la barra superior. */
  evento?: EventoBarraV5 | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const status = useOpsStatus();
  const [isDoorRole, setIsDoorRole] = useState(false);
  const [roleKey, setRoleKey] = useState('');
  // Cada cuenta ve solo sus módulos: lo que no es suyo no sale en el menú, la paleta ni las teclas.
  const modulos = useModulos(roleKey || null);
  const abre = useCallback((href: string) => !modulos || puedeAbrir(href, modulos), [modulos]);
  const [menuOpen, setMenuOpen] = useState(false);

  // Guardia por rol en el cliente: el personal de puerta solo usa /acceso.
  // (El API también debe rechazar venta y turno para SCANNER.)
  useEffect(() => {
    const role = getTaquillaUser()?.role ?? '';
    const doorOnly = role === 'SCANNER';
    setRoleKey(role);
    setIsDoorRole(doorOnly);
    if (doorOnly && pathname !== '/acceso') router.replace('/acceso');
  }, [pathname, router]);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // En captura: la puerta escucha Esc para su propio paso y se quedaba con la tecla antes que el menú.
      e.stopPropagation();
      setMenuOpen(false);
    };
    document.addEventListener('keydown', onKey, true);
    // Con el menú abierto, la pantalla de atrás no se desplaza.
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prev;
    };
  }, [menuOpen]);
  const width = size ?? (wide ? 'wide' : 'sm');
  const pageClass =
    width === 'wide' ? styles.pageWide : width === 'md' ? styles.pageMd : styles.page;

  const [terminalLabel, setTerminalLabel] = useState('TAQ-01');
  const [cashierName, setCashierName] = useState('Cajero');
  const [time, setTime] = useState('');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [shift, setShift] = useState<SessionSummary | null>(null);
  const [cashierShort, setCashierShort] = useState('');
  const [orgName, setOrgName] = useState('');
  const [hasSession, setHasSession] = useState(false);

  useEffect(() => {
    setTerminalLabel(getTerminalLabel());
    setHasSession(Boolean(getSessionId()));
    const org = getOrgName();
    setOrgName(org === 'TAQUILLA' ? '' : org);
    const user = getTaquillaUser();
    setCashierName(
      user ? [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email : getOrgName()
    );
    setCashierShort(
      user
        ? [user.firstName, user.lastName ? `${user.lastName.charAt(0)}.` : '']
            .filter(Boolean)
            .join(' ') || user.email
        : ''
    );
  }, []);

  // Resumen del turno para la barra: se pide al entrar, cada 30 s y cuando la
  // venta avisa que cobró. Sin turno abierto o sin red la barra no inventa cifras.
  useEffect(() => {
    let alive = true;
    const load = () => {
      const sessionId = getSessionId();
      if (alive) setHasSession(Boolean(sessionId));
      if (!sessionId || !getTaquillaToken() || !navigator.onLine) return;
      fetchSessionSummary(sessionId)
        .then((data) => {
          if (alive) setShift(data);
        })
        .catch(() => undefined);
    };
    load();
    const id = setInterval(load, 30000);
    window.addEventListener('bt-shift-refresh', load);
    return () => {
      alive = false;
      clearInterval(id);
      window.removeEventListener('bt-shift-refresh', load);
    };
  }, []);

  useEffect(() => {
    const tick = () => {
      const d = new Date();
      setTime(uiTime(d));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  const palette = useMemo<PaletteItem[]>(
    () => [
      { label: 'Cortesía', keys: 'C', run: () => router.push('/venta?comp=1') },
      {
        label: 'Reimprimir',
        keys: 'F7',
        run: () => {
          const receipt = getLastReceipt();
          if (receipt) void printReceipt(receipt, { reimpresion: true });
        },
      },
      ...(abre('/willcall')
        ? [
            { label: 'Entregar', keys: 'F4', run: () => router.push('/willcall') },
            { label: 'Buscar boleto', keys: 'F3', run: () => router.push('/buscar') },
          ]
        : []),
      { label: 'Corte de caja', keys: 'F12', run: () => router.push('/corte') },
      { label: 'Funciones', keys: 'F2', run: () => router.push('/venta') },
      { label: 'Conectar impresora', keys: '', run: () => void connectSerialPrinter() },
    ],
    [router, abre]
  );

  const globalHotkeys = useMemo<Hotkey[]>(
    () => [
      {
        keys: 'F1',
        label: 'Venta',
        whileTyping: true,
        hidden: true,
        run: () => router.push('/venta'),
      },
      {
        keys: 'Ctrl+K',
        label: 'Paleta',
        whileTyping: true,
        hidden: true,
        match: (e) => (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k',
        run: () => {
          setPaletteIndex(0);
          setPaletteOpen(true);
        },
      },
      {
        keys: 'F2',
        label: 'Funciones',
        whileTyping: true,
        hidden: true,
        run: () => router.push('/venta'),
      },
      ...(abre('/buscar')
        ? [
            {
              keys: 'F3',
              label: 'Buscar',
              whileTyping: true,
              hidden: true,
              run: () => router.push('/buscar'),
            } satisfies Hotkey,
            {
              keys: 'F4',
              label: 'Entregar',
              whileTyping: true,
              hidden: true,
              run: () => router.push('/willcall'),
            } satisfies Hotkey,
          ]
        : []),
      ...(abre('/acceso')
        ? [
            {
              keys: 'F6',
              label: 'Acceso',
              whileTyping: true,
              hidden: true,
              run: () => router.push('/acceso'),
            } satisfies Hotkey,
          ]
        : []),
      {
        keys: 'F7',
        label: 'Reimprimir',
        whileTyping: true,
        hidden: true,
        run: () => {
          const receipt = getLastReceipt();
          if (receipt) void printReceipt(receipt, { reimpresion: true });
        },
      },
      {
        keys: 'F12',
        label: 'Corte',
        whileTyping: true,
        hidden: true,
        run: () => router.push('/corte'),
      },
      ...(escapeGoesBack
        ? [
            {
              keys: 'Esc',
              label: 'Volver',
              whileTyping: true,
              hidden: true,
              match: (e: KeyboardEvent) => e.key === 'Escape',
              run: () => router.push(backHref),
            } satisfies Hotkey,
          ]
        : []),
    ],
    [router, backHref, escapeGoesBack, abre]
  );

  const paletteHotkeys = useMemo<Hotkey[]>(
    () =>
      paletteOpen
        ? [
            {
              keys: 'Esc',
              label: 'Cerrar paleta',
              whileTyping: true,
              hidden: true,
              match: (e) => e.key === 'Escape',
              run: () => setPaletteOpen(false),
            },
            {
              keys: '↑↓',
              label: 'Mover',
              whileTyping: true,
              hidden: true,
              match: (e) => e.key === 'ArrowDown' || e.key === 'ArrowUp',
              run: (e) => {
                setPaletteIndex((i) => {
                  const next = e.key === 'ArrowDown' ? i + 1 : i - 1;
                  return (next + palette.length) % palette.length;
                });
              },
            },
            {
              keys: 'Enter',
              label: 'Abrir',
              whileTyping: true,
              hidden: true,
              match: (e) => e.key === 'Enter',
              run: () => {
                palette[paletteIndex]?.run();
                setPaletteOpen(false);
              },
            },
          ]
        : [],
    [paletteOpen, palette, paletteIndex]
  );

  const merged = useMemo(
    () => [...paletteHotkeys, ...hotkeys, ...globalHotkeys],
    [paletteHotkeys, hotkeys, globalHotkeys]
  );
  useHotkeys(merged, hotkeysEnabled);

  // Hora y día en America/Mexico_City (la misma zona del reloj). Un turno abierto otro día lleva la fecha: sin ella,
  // «abierto 11:22» con el reloj en 10:39 se leía como una hora futura (16-12: el turno era del 11 de diciembre).
  const openedAt = shift?.startTime ? openedLabel(shift.startTime) : null;
  // Un turno que abrió otro día sigue vendiendo en silencio y el corte mezcla días: se avisa en el encabezado.
  const shiftStale =
    Boolean(shift?.startTime) && dayKey(new Date(shift!.startTime)) !== dayKey(new Date());
  const shiftLine = [
    cashierShort ? `Turno de ${cashierShort}` : cashierName,
    openedAt ? `abierto ${openedAt}` : null,
    shift ? `fondo ${formatTicketAmount(Number(shift.openingCash) || 0)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const paletteNode = paletteOpen ? (
    <div className={styles.paletteScrim} role="presentation" onClick={() => setPaletteOpen(false)}>
      <div
        className={styles.palette}
        role="dialog"
        aria-label="Paleta"
        onClick={(e) => e.stopPropagation()}
      >
        <ul className={styles.paletteList}>
          {palette.map((item, i) => (
            <li key={item.label}>
              <button
                type="button"
                className={i === paletteIndex ? styles.paletteOn : styles.paletteRow}
                onMouseEnter={() => setPaletteIndex(i)}
                onClick={() => {
                  item.run();
                  setPaletteOpen(false);
                }}
              >
                <span>{item.label}</span>
                {item.keys ? <kbd>{item.keys}</kbd> : null}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  ) : null;

  if (process.env.NEXT_PUBLIC_SISTEMA_UNICO === '1' && variant === 'sistema') {
    return (
      <ShiftContext.Provider
        value={{ summary: shift, openedLabel: openedAt, stale: shiftStale, abierto: hasSession }}
      >
        {isDoorRole && pathname !== '/acceso' ? null : children}
        <HotkeyBar hotkeys={merged} enabled={hotkeysEnabled} boton={false} />
        {paletteNode}
      </ShiftContext.Provider>
    );
  }

  if (variant === 'v5') {
    const shiftInfo: ShiftInfo = {
      summary: shift,
      openedLabel: openedAt,
      stale: shiftStale,
      abierto: hasSession,
    };
    return (
      <ShiftContext.Provider value={shiftInfo}>
        <ShellV5
          abre={abre}
          eventHue={eventHue}
          title={title}
          terminalLabel={whoMain ?? terminalLabel}
          orgName={orgName}
          cashierName={cashierName}
          roleLabel={ROLE_LABEL[roleKey] ?? 'Taquilla'}
          shift={shiftInfo}
          hasSession={hasSession}
          status={status}
          isDoorRole={isDoorRole}
          pathname={pathname}
          menu={MENU_V5.filter((m) => abre(m.href))}
          menuOpen={menuOpen}
          setMenuOpen={setMenuOpen}
          hotkeys={merged}
          hotkeysEnabled={hotkeysEnabled}
          hints={hints}
          footNote={footNote}
          evento={evento}
          overlay={paletteNode}
        >
          {isDoorRole && pathname !== '/acceso' ? null : children}
        </ShellV5>
      </ShiftContext.Provider>
    );
  }

  return (
    <div className={fill ? styles.shellFill : styles.shell}>
      <header className={styles.topbar}>
        <Link
          href={isDoorRole ? '/acceso' : '/venta'}
          className={styles.brand}
          aria-label={isDoorRole ? 'Black Ticket, puerta' : 'Black Ticket, venta'}
        >
          <BrandLogo tone="white" size={26} />
        </Link>
        <div className={styles.who}>
          <span
            className={styles.whoMain}
            title={whoMain ?? `${terminalLabel}${orgName ? ` · ${orgName}` : ''}`}
          >
            {whoMain ?? `${terminalLabel}${orgName ? ` · ${orgName}` : ''}`}
          </span>
          {fill && headerExtra && !whoSub ? (
            <div className={styles.whoExtra}>{headerExtra}</div>
          ) : shiftStale && !whoSub && !door ? (
            <span className={styles.whoSubStale} title={shiftLine}>
              {shiftLine}
              <Link href="/corte" className={styles.staleLink}>
                Turno de otro día · cerrar
              </Link>
            </span>
          ) : (
            <span className={styles.whoSub} title={whoSub ?? shiftLine}>
              {whoSub ?? shiftLine}
            </span>
          )}
        </div>
        <div className={styles.topRight}>
          <NetStatus status={status} />
          {shift && !door ? (
            <div className={styles.sales}>
              <span>Ventas del turno</span>
              <strong>
                {formatTicketAmount(Number(shift.totalRevenue) || 0)} ·{' '}
                {String(shift.totalTransactions)}{' '}
                {shift.totalTransactions === 1 ? 'venta' : 'ventas'}
              </strong>
            </div>
          ) : null}
          {/* El menú también está en la puerta: sin él, quien no es personal de puerta no tenía cómo salir. */}
          {isDoorRole ? null : (
            <div className={styles.menuWrap}>
              <button
                type="button"
                className={styles.topBtn}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((v) => !v)}
              >
                Menú
              </button>
              {menuOpen ? (
                <>
                  <button
                    type="button"
                    className={styles.menuScrim}
                    aria-label="Cerrar menú"
                    onClick={() => setMenuOpen(false)}
                  />
                  <nav className={styles.menu} aria-label="Pantallas de la taquilla">
                    <button
                      type="button"
                      className={`${styles.topBtn} ${styles.menuClose}`}
                      onClick={() => setMenuOpen(false)}
                    >
                      Cerrar
                    </button>
                    {NAV_ITEMS.filter((i) => abre(i.href)).map((item) => (
                      <Link
                        key={item.href}
                        href={item.href}
                        className={pathname === item.href ? styles.menuItemOn : styles.menuItem}
                        aria-current={pathname === item.href ? 'page' : undefined}
                      >
                        <IconTile name={item.glyph} tone={item.tone} size="sm" />
                        <span className={styles.menuLabel}>{item.label}</span>
                        <kbd>{item.keys}</kbd>
                      </Link>
                    ))}
                  </nav>
                </>
              ) : null}
            </div>
          )}
          <HotkeyBar hotkeys={merged} enabled={hotkeysEnabled && !menuOpen} />
          <p className={styles.clock}>{time}</p>
        </div>
      </header>

      <div className={styles.frame}>
        <div className={fill ? styles.pageFill : pageClass}>
          {fill ? null : (
            <div className={styles.viewHead}>
              <div className={styles.viewTitleBlock}>
                {eyebrow ? <p className={styles.eyebrow}>{eyebrow}</p> : null}
                <h1 className={styles.viewTitle}>{title}</h1>
              </div>
              {headerAside ? <div className={styles.viewAside}>{headerAside}</div> : null}
              {headerExtra ? <div className={styles.viewExtra}>{headerExtra}</div> : null}
            </div>
          )}
          {fill ? <h1 className={styles.srOnly}>{title}</h1> : null}
          <div className={fill ? styles.bodyFill : styles.body}>
            {isDoorRole && pathname !== '/acceso' ? null : children}
          </div>
        </div>
      </div>

      {paletteNode}
    </div>
  );
}
