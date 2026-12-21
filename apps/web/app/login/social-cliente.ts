// Entrar con Google y con Apple desde el navegador. Solo corre cuando el servidor tiene el proveedor activo y esta web
// tiene sus identificadores públicos (ver `lib/inicio/social.ts`). El navegador consigue el ID token del proveedor y el API
// (`POST /auth/google`, `/auth/apple`) lo verifica: aquí no se confía en nada que no firme el proveedor.
import { mensajeSocial, type ProveedorSocial } from '@/lib/inicio/social';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

const GOOGLE_JS = 'https://accounts.google.com/gsi/client';
const APPLE_JS =
  'https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/es_MX/appleid.auth.js';

type GoogleId = {
  initialize(config: {
    client_id: string;
    nonce: string;
    callback: (respuesta: { credential?: string }) => void;
    ux_mode?: 'popup' | 'redirect';
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
    itp_support?: boolean;
  }): void;
  renderButton(
    el: HTMLElement,
    opciones: {
      type?: 'standard' | 'icon';
      theme?: 'outline' | 'filled_blue' | 'filled_black';
      size?: 'large' | 'medium' | 'small';
      text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
      shape?: 'rectangular' | 'pill';
      logo_alignment?: 'left' | 'center';
      width?: number;
      locale?: string;
    }
  ): void;
};

type AppleAuth = {
  init(config: {
    clientId: string;
    scope: string;
    redirectURI: string;
    state: string;
    nonce: string;
    usePopup: boolean;
  }): void;
  signIn(): Promise<{
    authorization?: { id_token?: string };
    user?: { name?: { firstName?: string; lastName?: string } };
  }>;
};

declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleId } };
    AppleID?: { auth?: AppleAuth };
  }
}

const cargados = new Map<string, Promise<void>>();

/** Carga un script de un proveedor una sola vez. */
function cargarScript(src: string): Promise<void> {
  const previo = cargados.get(src);
  if (previo) return previo;
  const promesa = new Promise<void>((resolver, rechazar) => {
    const el = document.createElement('script');
    el.src = src;
    el.async = true;
    el.defer = true;
    el.onload = () => resolver();
    el.onerror = () => {
      cargados.delete(src);
      rechazar(new Error('script'));
    };
    document.head.appendChild(el);
  });
  cargados.set(src, promesa);
  return promesa;
}

/** Código de un solo uso (10 min) que el API pide antes de abrir el SDK del proveedor. */
async function pedirNonce(): Promise<string> {
  const res = await fetch(`${API}/auth/social/nonce`, { method: 'POST' });
  const data = (await res.json().catch(() => ({}))) as { nonce?: unknown };
  if (!res.ok || typeof data.nonce !== 'string' || !data.nonce) throw new Error('nonce');
  return data.nonce;
}

export type SesionSocial = {
  accessToken: string;
  user: { id: string; email: string; firstName: string; lastName: string; role: string };
};

export type ResultadoSocial = { ok: true; sesion: SesionSocial } | { ok: false; mensaje: string };

/** Manda al API el ID token que entregó el proveedor. */
export async function enviarIdToken(
  proveedor: ProveedorSocial,
  idToken: string,
  nonce: string,
  nombre?: { firstName?: string; lastName?: string }
): Promise<ResultadoSocial> {
  try {
    const res = await fetch(`${API}/auth/${proveedor}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken, nonce, ...nombre }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      accessToken?: string;
      user?: SesionSocial['user'];
      code?: unknown;
      message?: unknown;
    };
    if (!res.ok || !data.accessToken || !data.user) {
      return {
        ok: false,
        mensaje: mensajeSocial(proveedor, res.status, data.code, data.message),
      };
    }
    return { ok: true, sesion: { accessToken: data.accessToken, user: data.user } };
  } catch {
    return {
      ok: false,
      mensaje: 'No pudimos conectarnos. Revisa tu conexión e inténtalo otra vez.',
    };
  }
}

/**
 * Pinta el botón oficial de Google dentro de `contenedor`. Va encima, transparente, del botón con el diseño de la tienda:
 * es la forma que da Google de recibir el ID token en la web (un botón propio no puede pedirlo). Devuelve `false` si el
 * script de Google no cargó (sin red, bloqueador): el botón visible avisa al tocarlo.
 */
export async function montarBotonGoogle(
  contenedor: HTMLElement,
  clientId: string,
  alRecibir: (idToken: string, nonce: string) => void
): Promise<boolean> {
  try {
    await cargarScript(GOOGLE_JS);
    const nonce = await pedirNonce();
    const id = window.google?.accounts?.id;
    if (!id) return false;
    id.initialize({
      client_id: clientId,
      nonce,
      callback: (r) => {
        if (r.credential) alRecibir(r.credential, nonce);
      },
      ux_mode: 'popup',
      auto_select: false,
      cancel_on_tap_outside: true,
      itp_support: true,
    });
    contenedor.replaceChildren();
    id.renderButton(contenedor, {
      type: 'standard',
      theme: 'outline',
      size: 'large',
      text: 'continue_with',
      shape: 'pill',
      logo_alignment: 'left',
      // Google acepta de 200 a 400 px.
      width: Math.min(400, Math.max(200, Math.round(contenedor.clientWidth))),
      locale: 'es-419',
    });
    return true;
  } catch {
    return false;
  }
}

export type IntentoApple =
  | { tipo: 'token'; idToken: string; nonce: string; firstName?: string; lastName?: string }
  | { tipo: 'cancelado' }
  | { tipo: 'error' };

/**
 * Deja listo a Apple (script, código de un solo uso y `init`) ANTES del toque: la ventana de Apple debe abrirse en el mismo
 * toque de la persona, y Safari la bloquea si antes hay que esperar la red. Devuelve el código, o `null` si no cargó.
 */
export async function prepararApple(config: {
  serviceId: string;
  redirectUri: string;
}): Promise<string | null> {
  try {
    await cargarScript(APPLE_JS);
    const auth = window.AppleID?.auth;
    if (!auth) return null;
    const nonce = await pedirNonce();
    auth.init({
      clientId: config.serviceId,
      scope: 'name email',
      redirectURI: config.redirectUri,
      state: 'bt',
      nonce,
      usePopup: true,
    });
    return nonce;
  } catch {
    return null;
  }
}

/** Abre la ventana de Apple. Apple da el nombre solo la primera vez que la persona autoriza: viaja con el token. */
export async function entrarConApple(nonce: string): Promise<IntentoApple> {
  try {
    const auth = window.AppleID?.auth;
    if (!auth) return { tipo: 'error' };
    const r = await auth.signIn();
    const idToken = r.authorization?.id_token;
    if (!idToken) return { tipo: 'error' };
    return {
      tipo: 'token',
      idToken,
      nonce,
      firstName: r.user?.name?.firstName,
      lastName: r.user?.name?.lastName,
    };
  } catch (e) {
    const error = (e as { error?: unknown } | null)?.error;
    // Cerrar la ventana o negar el permiso no es un fallo: no se muestra nada.
    if (error === 'popup_closed_by_user' || error === 'user_cancelled_authorize') {
      return { tipo: 'cancelado' };
    }
    return { tipo: 'error' };
  }
}
