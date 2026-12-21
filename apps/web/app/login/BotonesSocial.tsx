'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { comun as c } from '@/components/inicio/Campo';
import {
  SIN_SOCIAL,
  SOCIAL_SIMULADO,
  hayAccesoSocial,
  mensajeSocial,
  type AccesoSocial,
  type ProveedorSocial,
} from '@/lib/inicio/social';
import {
  enviarIdToken,
  entrarConApple,
  montarBotonGoogle,
  prepararApple,
  type SesionSocial,
} from './social-cliente';
import own from './login.module.scss';

const Contexto = createContext<AccesoSocial>(SIN_SOCIAL);

/**
 * Qué botones hay: lo calcula el servidor en el layout (`GET /app/config` + identificadores de esta web) y lo reparte aquí.
 * En desarrollo, `?social=simulado` los enseña como si el servidor los tuviera activos (para diseño y capturas).
 */
export function ProveedorSocial({ valor, children }: { valor: AccesoSocial; children: ReactNode }) {
  const [acceso, setAcceso] = useState(valor);
  useEffect(() => {
    if (
      process.env.NODE_ENV !== 'production' &&
      new URLSearchParams(window.location.search).get('social') === 'simulado'
    ) {
      setAcceso(SOCIAL_SIMULADO);
    }
  }, []);
  return <Contexto.Provider value={acceso}>{children}</Contexto.Provider>;
}

export function useAccesoSocial(): AccesoSocial {
  return useContext(Contexto);
}

/** «G» de Google, a cuatro colores y sin cambios (reglas de marca de Google). Mismos trazos que la app de Android. */
function GoogleG() {
  return (
    <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true" focusable="false">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

/** Manzana de Apple, un solo color (toma el del texto del botón). */
function AppleLogo() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"
      />
    </svg>
  );
}

type Props = {
  /** Poner la raya con «o» antes (cuando arriba no hay otra opción que ya la traiga). */
  separador?: boolean;
  /** Una sesión nueva: guardarla y llevar a la persona a donde iba. */
  alEntrar: (sesion: SesionSocial) => void;
  /** Un intento que no salió: se dice en el mismo aviso rojo del formulario. */
  alFallar: (mensaje: string) => void;
};

/**
 * «Continuar con Apple» y «Continuar con Google». Cada uno sale solo si el servidor lo tiene activo y esta web tiene sus
 * identificadores; sin ninguno, no ocupa lugar. El de Google es el botón de la tienda con el botón oficial de Google encima,
 * transparente: así el diseño es el de la tienda y el ID token lo entrega Google, como pide.
 */
export function BotonesSocial({ separador = false, alEntrar, alFallar }: Props) {
  const acceso = useAccesoSocial();
  const simulado = acceso.google?.clientId === 'simulado' || acceso.apple?.serviceId === 'simulado';
  const googleId = acceso.google && !simulado ? acceso.google.clientId : null;
  const apple = acceso.apple && !simulado ? acceso.apple : null;

  const cb = useRef({ alEntrar, alFallar });
  useEffect(() => {
    cb.current = { alEntrar, alFallar };
  });

  const googleEl = useRef<HTMLDivElement>(null);
  const [googleListo, setGoogleListo] = useState(false);
  const [ocupado, setOcupado] = useState<ProveedorSocial | null>(null);
  const [aviso, setAviso] = useState('');
  const nonceApple = useRef<string | null>(null);

  // Google: el botón oficial se vuelve a armar con un código nuevo (cada uno vale una sola vez y 10 minutos).
  useEffect(() => {
    const el = googleEl.current;
    if (!googleId || !el) return;
    let vivo = true;
    const montar = async () => {
      const ok = await montarBotonGoogle(el, googleId, (idToken, nonce) => {
        void (async () => {
          setOcupado('google');
          const r = await enviarIdToken('google', idToken, nonce);
          if (!vivo) return;
          setOcupado(null);
          if (r.ok) cb.current.alEntrar(r.sesion);
          else {
            cb.current.alFallar(r.mensaje);
            void montar();
          }
        })();
      });
      if (vivo) setGoogleListo(ok);
    };
    void montar();
    const t = window.setInterval(() => void montar(), 8 * 60_000);
    return () => {
      vivo = false;
      window.clearInterval(t);
    };
  }, [googleId]);

  // Apple: todo listo antes del toque, para que su ventana abra en el mismo toque.
  const appleServiceId = apple?.serviceId;
  const appleRedirectUri = apple?.redirectUri;
  useEffect(() => {
    if (!appleServiceId || !appleRedirectUri) return;
    let vivo = true;
    const preparar = async () => {
      const n = await prepararApple({ serviceId: appleServiceId, redirectUri: appleRedirectUri });
      if (vivo) nonceApple.current = n;
    };
    void preparar();
    const t = window.setInterval(() => void preparar(), 8 * 60_000);
    return () => {
      vivo = false;
      window.clearInterval(t);
    };
  }, [appleServiceId, appleRedirectUri]);

  if (!hayAccesoSocial(acceso)) return null;

  async function tocarApple() {
    setAviso('');
    if (simulado) {
      setAviso('Vista de diseño: aquí se abriría la ventana de Apple.');
      return;
    }
    const nonce = nonceApple.current;
    if (!nonce) {
      cb.current.alFallar('No pudimos abrir Apple. Revisa tu conexión o entra con tu correo.');
      return;
    }
    nonceApple.current = null;
    const intento = await entrarConApple(nonce);
    if (intento.tipo === 'cancelado') {
      if (appleServiceId && appleRedirectUri) {
        nonceApple.current = await prepararApple({
          serviceId: appleServiceId,
          redirectUri: appleRedirectUri,
        });
      }
      return;
    }
    if (intento.tipo === 'error') {
      cb.current.alFallar(mensajeSocial('apple', 0, null, null));
      if (appleServiceId && appleRedirectUri) {
        nonceApple.current = await prepararApple({
          serviceId: appleServiceId,
          redirectUri: appleRedirectUri,
        });
      }
      return;
    }
    setOcupado('apple');
    const r = await enviarIdToken('apple', intento.idToken, intento.nonce, {
      firstName: intento.firstName,
      lastName: intento.lastName,
    });
    setOcupado(null);
    if (r.ok) {
      cb.current.alEntrar(r.sesion);
      return;
    }
    cb.current.alFallar(r.mensaje);
    if (appleServiceId && appleRedirectUri) {
      nonceApple.current = await prepararApple({
        serviceId: appleServiceId,
        redirectUri: appleRedirectUri,
      });
    }
  }

  function tocarGoogle() {
    setAviso('');
    if (simulado) {
      setAviso('Vista de diseño: aquí se abriría la ventana de Google.');
      return;
    }
    // Si el botón oficial de Google estuviera encima, este toque no llegaría: llega solo cuando no cargó.
    cb.current.alFallar(
      'No pudimos abrir Google. Revisa tu conexión o desactiva el bloqueador y vuelve a intentarlo.'
    );
  }

  return (
    <div className={own.soc}>
      {separador ? (
        <div className={c.or}>
          <span>o</span>
        </div>
      ) : null}
      {acceso.apple ? (
        <button
          type="button"
          className={`${c.btn} ${c.line} ${c.lg} ${c.block} ${own.socApple}`}
          onClick={() => void tocarApple()}
          disabled={ocupado !== null}
        >
          <AppleLogo />
          {ocupado === 'apple' ? 'Un momento…' : 'Continuar con Apple'}
        </button>
      ) : null}
      {acceso.google ? (
        <div className={own.socG}>
          <button
            type="button"
            className={`${c.btn} ${c.line} ${c.lg} ${c.block} ${own.socGoogle}`}
            onClick={tocarGoogle}
            disabled={ocupado !== null}
            tabIndex={googleListo ? -1 : 0}
            aria-hidden={googleListo ? true : undefined}
          >
            <GoogleG />
            {ocupado === 'google' ? 'Un momento…' : 'Continuar con Google'}
          </button>
          <div ref={googleEl} className={own.socGHit} />
        </div>
      ) : null}
      {aviso ? (
        <p className={own.socAviso} role="status">
          {aviso}
        </p>
      ) : null}
    </div>
  );
}
