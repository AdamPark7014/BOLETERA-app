'use client';

import { useEffect, useState } from 'react';
import { getSalesMatrix, type SalesMatrix } from '@/lib/promoter-api';
import { claveDiaMx } from '../../_listas/fechas';

export type CapaVenta = {
  id: string;
  nombre: string;
  /** Boletos acumulados al final de cada día de `dias`. */
  acumulado: number[];
  total: number;
};

export type ZonaVenta = {
  /** Boletos vendidos en los últimos 7 días. */
  semana: number;
  /** Boletos por día, de los últimos 14 días (el más viejo primero). */
  diario: number[];
  ingresos: number;
  boletos: number;
};

export type VentaPorZona = {
  estado: 'cargando' | 'listo' | 'error';
  /** Días del eje X, `AAAA-MM-DD`, sin huecos. */
  dias: string[];
  capas: CapaVenta[];
  total: number;
  porZona: Record<string, ZonaVenta>;
  ingresos: number;
};

const VACIO: VentaPorZona = {
  estado: 'cargando',
  dias: [],
  capas: [],
  total: 0,
  porZona: {},
  ingresos: 0,
};

const DIA = 86_400_000;

// Aritmética de claves de día: el medio día UTC de cada clave `AAAA-MM-DD` (sin zona horaria de por medio).
function aDia(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function dMs(dia: string): number {
  return Date.parse(`${dia}T00:00:00Z`);
}

/** Capas del gráfico: las `capas` zonas que más vendieron y «Otras zonas» con el resto. */
export function armarVenta(m: SalesMatrix, capas = 4, hoyMs = Date.now()): VentaPorZona {
  const porOferta = new Map<string, Map<string, number>>();
  const zona: Record<string, ZonaVenta> = {};
  let ingresos = 0;
  let primero: string | null = null;
  for (const c of m.cells) {
    if (!c.day) continue;
    const dias = porOferta.get(c.offerId) ?? new Map<string, number>();
    dias.set(c.day, (dias.get(c.day) ?? 0) + c.tickets);
    porOferta.set(c.offerId, dias);
    ingresos += c.revenue;
    if (primero == null || c.day < primero) primero = c.day;
  }
  // «Hoy» es el día de México, igual que las claves de `sales-daily`; con el día UTC, desde las 18:00 el eje
  // crecía un día de más y la semana corría 6 horas.
  const hoy = claveDiaMx(hoyMs) ?? aDia(hoyMs);
  if (primero == null) return { ...VACIO, estado: 'listo', porZona: zona };
  // El eje arranca un día antes de la primera venta para que la curva nazca desde cero.
  const ini = dMs(primero) - DIA;
  const fin = Math.max(dMs(hoy), dMs(primero));
  const dias: string[] = [];
  for (let t = ini; t <= fin; t += DIA) dias.push(aDia(t));

  const totalDe = (offerId: string) =>
    [...(porOferta.get(offerId)?.values() ?? [])].reduce((a, b) => a + b, 0);
  const nombres = new Map(m.zones.map((z) => [z.offerId, z.name]));
  const ids = [...porOferta.keys()].sort((a, b) => totalDe(b) - totalDe(a));

  const serie = (lista: string[]) =>
    dias.map((d) => lista.reduce((s, id) => s + (porOferta.get(id)?.get(d) ?? 0), 0));
  const acumular = (v: number[]) => {
    let s = 0;
    return v.map((x) => (s += x));
  };

  const top = ids.slice(0, capas);
  const resto = ids.slice(capas);
  const resultado: CapaVenta[] = top.map((id) => {
    const a = acumular(serie([id]));
    return { id, nombre: nombres.get(id) ?? 'Zona', acumulado: a, total: a[a.length - 1] ?? 0 };
  });
  if (resto.length > 0) {
    const a = acumular(serie(resto));
    resultado.push({
      id: '__otras',
      nombre: 'Otras zonas',
      acumulado: a,
      total: a[a.length - 1] ?? 0,
    });
  }

  const ultimos14 = Array.from({ length: 14 }, (_, i) => aDia(dMs(hoy) - (13 - i) * DIA));
  for (const id of ids) {
    const d = porOferta.get(id)!;
    const diario = ultimos14.map((x) => d.get(x) ?? 0);
    zona[id] = {
      semana: diario.slice(7).reduce((a, b) => a + b, 0),
      diario,
      boletos: totalDe(id),
      ingresos: 0,
    };
  }
  for (const c of m.cells) {
    const z = zona[c.offerId];
    if (z) z.ingresos += c.revenue;
  }

  return {
    estado: 'listo',
    dias,
    capas: resultado,
    total: resultado.reduce((s, c) => s + c.total, 0),
    porZona: zona,
    ingresos,
  };
}

/** Venta por zona y por día del evento (la matriz de ventas del API; sin cargos ni cortesías). */
export function useVentaPorZona(
  token: string | null,
  eventId: string | null,
  activo = true
): VentaPorZona {
  const [datos, setDatos] = useState<VentaPorZona>(VACIO);
  useEffect(() => {
    if (!activo) {
      setDatos({ ...VACIO, estado: 'error' });
      return;
    }
    if (!token || !eventId) return;
    let vivo = true;
    setDatos(VACIO);
    getSalesMatrix(token, eventId)
      .then((m) => {
        if (vivo) setDatos(armarVenta(m));
      })
      .catch(() => {
        if (vivo) setDatos({ ...VACIO, estado: 'error' });
      });
    return () => {
      vivo = false;
    };
  }, [token, eventId, activo]);
  return datos;
}
