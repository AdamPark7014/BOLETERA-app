import { API_BASE, getTenantHostHeaders } from '@/lib/api';
import { EsperaCliente, type Claim, type View } from './EsperaCliente';

/** Pide el turno en el servidor: así un enlace ya usado o mal copiado se resuelve sin un 404 en el navegador. */
async function leerTurno(token: string): Promise<View> {
  if (!token) {
    return {
      kind: 'error',
      icono: 'nu',
      title: 'Enlace incompleto',
      body: 'Falta el código de la lista de espera.',
    };
  }
  try {
    const res = await fetch(`${API_BASE}/waitlist/claim/${encodeURIComponent(token)}`, {
      headers: { 'Content-Type': 'application/json', ...(await getTenantHostHeaders()) },
      cache: 'no-store',
    });
    if (res.status === 404) {
      return {
        kind: 'error',
        icono: 'nu',
        title: 'No encontramos ese enlace',
        body: 'Puede que ya se haya usado o que el enlace esté mal copiado.',
      };
    }
    if (res.status === 400) return { kind: 'expired' };
    if (!res.ok) throw new Error('fail');
    return { kind: 'ready', claim: (await res.json()) as Claim };
  } catch {
    return {
      kind: 'error',
      icono: 'bad',
      title: 'No pudimos cargar tu lugar',
      body: 'Revisa tu conexión e inténtalo de nuevo en unos segundos.',
      reintentar: true,
    };
  }
}

export default async function EsperaPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <EsperaCliente token={token} inicial={await leerTurno(token)} />;
}
