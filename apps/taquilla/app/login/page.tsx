'use client';

import { friendlyError } from '@/lib/errors';
import { formatDateTime, formatTicketAmount, formatTime as uiTime } from '@boletera/ui';
import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BrandLogo, Field, StageArt, TicketButton } from '@boletera/ui';
import {
  ApiError,
  getTaquillaToken,
  getTaquillaUser,
  loginRequest,
  saveTaquillaSession,
} from '@/lib/auth';
import { fetchSessionSummary, getSessionId, openShift } from '@/lib/pos';
import styles from './login.module.scss';

export default function TaquillaLoginPage() {
  const [fieldErrors, setFieldErrors] = useState({ terminal: '', email: '', password: '' });
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [terminalId, setTerminalId] = useState('TAQ-01');
  const [openingCash, setOpeningCash] = useState('0.00');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [online, setOnline] = useState(true);
  const [time, setTime] = useState('');
  const [sessionExpired, setSessionExpired] = useState(false);
  const [alreadyOpen, setAlreadyOpen] = useState(false);
  const [cashierLabel, setCashierLabel] = useState('');
  /** El API devolvió un turno que ya estaba abierto: el fondo escrito no se aplicó y hay que decirlo. */
  const [resumed, setResumed] = useState<{
    openingCash: number;
    typed: number;
    startedAt: string | null;
  } | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setSessionExpired(params.get('reason') === 'session-expired');
    const open = Boolean(getTaquillaToken() && getSessionId());
    setAlreadyOpen(open);
    const user = getTaquillaUser();
    setCashierLabel(
      user ? [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email : ''
    );
  }, []);

  useEffect(() => {
    setOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  useEffect(() => {
    const tick = () => {
      setTime(uiTime(new Date()));
    };
    tick();
    const i = setInterval(tick, 1000);
    return () => clearInterval(i);
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (alreadyOpen) {
      router.replace('/venta');
      return;
    }
    const missing = {
      terminal: terminalId.trim() ? '' : 'Escribe el nombre de esta caja.',
      email: email.trim() ? '' : 'Escribe tu correo.',
      password: password ? '' : 'Escribe tu contraseña.',
    };
    setFieldErrors(missing);
    if (missing.terminal || missing.email || missing.password) return;
    setLoading(true);
    setError('');
    try {
      const { accessToken, user } = await loginRequest(email, password);
      if (!user?.organizationId) {
        throw new Error('Esta cuenta no tiene taquilla asignada. Pide acceso a tu gerente.');
      }

      saveTaquillaSession(accessToken, {
        terminalLabel: terminalId,
        user,
        cashierId: user.id,
      });

      // La puerta no maneja caja: abrir turno pedía /terminal/init-org, que un
      // SCANNER no puede llamar, y el login se quedaba en «Forbidden resource».
      if (user.role === 'SCANNER') {
        router.replace('/acceso');
        return;
      }

      const float = Number(openingCash);
      const typed = Number.isFinite(float) && float >= 0 ? float : 0;
      const shift = await openShift({
        organizationId: user.organizationId,
        cashierId: user.id,
        openingCash: typed,
        forceNew: false,
      });

      if (shift.resumed) {
        // Ya había un turno abierto (quizá de otro día): no se entra callado con un fondo distinto al escrito.
        const info = await fetchSessionSummary(shift.sessionId).catch(() => null);
        setResumed({
          openingCash: shift.openingCash,
          typed,
          startedAt: info?.startTime ?? shift.startedAt ?? null,
        });
        return;
      }

      router.replace('/venta');
    } catch (err) {
      setError(
        err instanceof ApiError && (err.status === 401 || err.status === 400)
          ? 'Correo o contraseña incorrectos.'
          : friendlyError(err, 'No se pudo abrir el turno. Intenta de nuevo.')
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className={styles.page}>
      <header className={styles.bar}>
        <BrandLogo tone="white" size={26} />
        <span className={styles.barLabel}>Taquilla</span>
        <p className={styles.clock}>{time}</p>
        <span className={styles.chip}>
          <span className={online ? styles.dotOn : styles.dotOff} aria-hidden="true" />
          {online ? 'En línea' : 'Sin red'}
        </span>
      </header>

      <div className={styles.art} aria-hidden="true">
        <StageArt seed="taquilla-black-ticket" />
      </div>
      <form className={styles.column} onSubmit={(e) => void submit(e)}>
        <h1>{alreadyOpen || resumed ? 'Turno abierto' : 'Abrir turno'}</h1>
        {resumed ? (
          <div className={styles.resumed} role="alert">
            <p>
              <strong>Ya hay un turno abierto a tu nombre</strong>
              {resumed.startedAt ? ` desde ${formatDateTime(resumed.startedAt)}` : ''}, con fondo de{' '}
              {formatTicketAmount(resumed.openingCash)}.
            </p>
            {Math.abs(resumed.openingCash - resumed.typed) > 0.005 ? (
              <p>
                El fondo que escribiste ({formatTicketAmount(resumed.typed)}) no se aplicó. Si ese
                turno ya terminó, ciérralo en el corte y abre uno nuevo.
              </p>
            ) : (
              <p>Si ese turno ya terminó, ciérralo en el corte y abre uno nuevo.</p>
            )}
            <div className={styles.resumedActions}>
              <TicketButton type="button" fullWidth onClick={() => router.replace('/venta')}>
                Seguir con este turno
              </TicketButton>
              <TicketButton
                type="button"
                variant="secondary"
                fullWidth
                onClick={() => router.replace('/corte')}
              >
                Ir al corte
              </TicketButton>
            </div>
          </div>
        ) : alreadyOpen ? (
          <p className={styles.read}>{cashierLabel || 'Cajero'} · fondo en esta terminal</p>
        ) : (
          <>
            <Field
              label="Terminal"
              value={terminalId}
              error={fieldErrors.terminal || undefined}
              onChange={(e) => setTerminalId(e.target.value.toUpperCase())}
              placeholder="TAQ-01"
              required
              autoComplete="off"
            />
            <Field
              label="Correo"
              type="email"
              autoComplete="username"
              value={email}
              error={fieldErrors.email || undefined}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <Field
              label="Contraseña"
              type="password"
              autoComplete="current-password"
              value={password}
              error={fieldErrors.password || undefined}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <Field
              label="Fondo"
              kind="money"
              inputMode="decimal"
              value={openingCash}
              onChange={(e) => setOpeningCash(e.target.value.replace(/[^\d.]/g, ''))}
              placeholder="0"
              required
            />
          </>
        )}

        {sessionExpired ? <p className={styles.error}>La sesión expiró. Vuelve a entrar.</p> : null}
        {error ? <p className={styles.error}>{error}</p> : null}

        {resumed ? null : (
          <TicketButton type="submit" fullWidth disabled={loading}>
            {loading ? 'Abriendo turno' : alreadyOpen ? 'Entrar al turno' : 'Abrir turno'}
          </TicketButton>
        )}
      </form>
    </main>
  );
}
