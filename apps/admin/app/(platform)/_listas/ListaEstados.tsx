'use client';

import Link from 'next/link';
import { V4Button, V4State } from '@boletera/ui';
import { ApiError } from '@/lib/api';

function iniciarSesionHref(): string {
  if (typeof window === 'undefined') return '/login';
  return `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
}

/** «Tu rol no tiene acceso»: una frase y una salida. Mismo texto que el resto del panel. */
export function ListaSinAcceso() {
  return (
    <V4State
      icon="lock-simple"
      title="No tienes acceso a esta pantalla"
      action={
        <V4Button as={Link} href="/dashboard" variant="secondary">
          Ir al inicio
        </V4Button>
      }
    >
      Pídelo a quien administra tu organización.
    </V4State>
  );
}

export function ListaSinSesion() {
  return (
    <V4State
      icon="lock-simple"
      title="Necesitas iniciar sesión"
      action={
        <V4Button as={Link} href={iniciarSesionHref()} variant="primary">
          Iniciar sesión
        </V4Button>
      }
    >
      No hay una sesión válida en este navegador, o la que había ya venció.
    </V4State>
  );
}

export function ListaSinOrganizacion() {
  return (
    <V4State
      icon="users"
      title="Tu usuario no tiene organización asignada"
      action={
        <V4Button as={Link} href="/settings/organization" variant="secondary">
          Ver organización
        </V4Button>
      }
    >
      Las pantallas de boletería piden una organización. Pide a un administrador que te invite a la
      correcta.
    </V4State>
  );
}

/** Error accionable: qué pasó y qué hacer. Nunca el cuerpo crudo del servidor. */
export function ListaError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const api = error instanceof ApiError ? error : null;
  if (api?.isForbidden && !api.isOrgDenied) return <ListaSinAcceso />;
  if (api?.isUnauthorized) {
    return (
      <V4State
        kind="error"
        title="Tu sesión expiró"
        action={
          <V4Button as={Link} href={iniciarSesionHref()} variant="primary">
            Iniciar sesión
          </V4Button>
        }
      >
        Inicia sesión otra vez para continuar.
      </V4State>
    );
  }
  if (api?.isOrgDenied) {
    return (
      <V4State kind="error" title="No tienes acceso a esta organización">
        Pide a un administrador que te invite.
      </V4State>
    );
  }
  const texto =
    api && api.status < 500 && api.status !== 0
      ? api.userMessage
      : 'Revisa tu conexión e intenta de nuevo.';
  return (
    <V4State
      kind="error"
      title="No pudimos cargar esto"
      action={
        onRetry ? (
          <V4Button variant="primary" onClick={onRetry}>
            Reintentar
          </V4Button>
        ) : null
      }
    >
      {texto}
    </V4State>
  );
}
