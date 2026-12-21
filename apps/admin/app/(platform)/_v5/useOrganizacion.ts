'use client';

import { useEffect, useState } from 'react';
import { adminApi } from '@/lib/api';

const guardado = new Map<string, string | null>();

/** Nombre de la organización de la sesión (tarjeta del menú). Una sola petición silenciosa; sin nombre, `null`. */
export function useNombreOrganizacion(
  token: string | null,
  organizationId: string | null
): string | null {
  const [nombre, setNombre] = useState<string | null>(() =>
    organizationId ? (guardado.get(organizationId) ?? null) : null
  );

  useEffect(() => {
    if (!token || !organizationId) return;
    if (guardado.has(organizationId)) {
      setNombre(guardado.get(organizationId) ?? null);
      return;
    }
    let vivo = true;
    adminApi<{ name?: unknown }>(`/organization/${organizationId}`, token, { silent: true })
      .then((org) => {
        const n = typeof org?.name === 'string' && org.name.trim() ? org.name.trim() : null;
        guardado.set(organizationId, n);
        if (vivo) setNombre(n);
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [token, organizationId]);

  return nombre;
}
