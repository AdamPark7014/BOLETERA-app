'use client';

import { useRouter } from 'next/navigation';
import { useState, type CSSProperties, type FormEvent } from 'react';
import { textos } from '@/lib/inicio/textos';
import { Icono } from './Icono';
import styles from './inicio.module.scss';

type Props = {
  ciudades: { nombre: string; cuenta: number }[];
  ciudad: string | null;
  consulta: string | null;
};

/**
 * Qué / Dónde / Cuándo. `/buscar` lee `q` y `city` y entiende fechas escritas como palabras («esta semana»), así que el
 * «Cuándo» se suma a lo que se busca en vez de inventar otro parámetro.
 */
export function Buscador({ ciudades, ciudad, consulta }: Props) {
  const t = textos();
  const router = useRouter();
  const [q, setQ] = useState(consulta ?? '');
  const [donde, setDonde] = useState(ciudad ?? '');
  const [cuando, setCuando] = useState('');

  const cuandoOpciones = [
    { valor: '', etiqueta: t.cualquierFecha },
    // El valor es la frase que entiende la búsqueda de la API, no texto de pantalla.
    { valor: 'esta semana', etiqueta: t.estaSemana },
    { valor: 'este fin de semana', etiqueta: t.esteFinDeSemana },
    { valor: 'este mes', etiqueta: t.esteMes },
  ];

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams();
    const texto = [q.trim(), cuando].filter(Boolean).join(' ');
    if (texto) params.set('q', texto);
    if (donde) params.set('city', donde);
    const qs = params.toString();
    router.push(qs ? `/buscar?${qs}` : '/buscar');
  };

  const cols = ciudades.length > 0 ? 2 : 1;

  return (
    <form
      className={styles.sbar}
      role="search"
      onSubmit={enviar}
      style={{ '--cols': cols } as CSSProperties}
    >
      <label className={styles.sg}>
        <b>{t.buscarEtiqueta}</b>
        <input
          type="search"
          name="q"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t.buscarPlaceholder}
          aria-label={t.buscarQue}
          autoComplete="off"
          enterKeyHint="search"
        />
      </label>
      {ciudades.length > 0 ? (
        <label className={`${styles.sg} ${styles.sgExtra}`}>
          <b>{t.dondeEtiqueta}</b>
          <select name="city" value={donde} onChange={(e) => setDonde(e.target.value)}>
            <option value="">{t.todasLasCiudades}</option>
            {ciudades.map((c) => (
              <option key={c.nombre} value={c.nombre}>
                {c.nombre}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className={`${styles.sg} ${styles.sgExtra}`}>
        <b>{t.cuandoEtiqueta}</b>
        <select name="when" value={cuando} onChange={(e) => setCuando(e.target.value)}>
          {cuandoOpciones.map((o) => (
            <option key={o.valor} value={o.valor}>
              {o.etiqueta}
            </option>
          ))}
        </select>
      </label>
      <button className={styles.go} type="submit" aria-label={t.buscarAria}>
        <Icono nombre="magnifying-glass-bold" tam={24} />
      </button>
    </form>
  );
}
