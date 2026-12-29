'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { precioCorto } from '@/lib/tienda/precio';
import type { Preventa } from '@/lib/tienda/portada';
import { Foto } from './Foto';
import { Ico } from './iconos';
import { colorDe } from './nombres';
import { Nombre } from './comunes';

const dos = (n: number) => String(n).padStart(2, '0');

function falta(hasta: string, ahora: number): [string, string][] {
  const s = Math.max(0, Math.floor((Date.parse(hasta) - ahora) / 1000));
  const dias = Math.floor(s / 86_400);
  const horas = Math.floor((s % 86_400) / 3600);
  const min: [string, string] = [dos(Math.floor((s % 3600) / 60)), 'min'];
  const seg: [string, string] = [dos(s % 60), 'seg'];
  // «00 días 00 horas» no dice nada: el reloj empieza en la primera cifra que cuenta.
  if (dias) return [[dos(dias), 'días'], [dos(horas), 'horas'], min, seg];
  if (horas) return [[dos(horas), 'horas'], min, seg];
  return [min, seg];
}

/** Preventas con el reloj que cuenta a la apertura (o al cierre) que dice el API. */
export function Preventas({ lista, ahora }: { lista: Preventa[]; ahora: string }) {
  const [reloj, setReloj] = useState(() => Date.parse(ahora));

  useEffect(() => {
    const andar = () => setReloj(Date.now());
    andar();
    const t = window.setInterval(andar, 1000);
    return () => window.clearInterval(t);
  }, []);

  // Cuando un reloj llega a cero se vuelve a pedir la página: la preventa ya cambió de estado.
  const router = useRouter();
  const vencida = lista.some((e) => Date.parse(e.hasta) <= reloj);
  useEffect(() => {
    if (vencida) router.refresh();
  }, [vencida, router]);

  return (
    <section className="preventas" id="preventas" aria-labelledby="preventas-t">
      <div className="w">
        <div className="sec-hd">
          <div>
            <h2 id="preventas-t">Preventas</h2>
            <p>El reloj dice cuánto falta para que abra la venta o para que cierre la preventa.</p>
          </div>
        </div>
        <div className="pre" data-scroll-x>
          {lista.map((e) => (
            <article key={e.id} className={`pre-c hov ${colorDe(e.clave)}`}>
              <Foto
                foto={e.foto}
                titulo={e.titulo}
                hue={e.hue}
                // En tableta la tercera tarjeta ocupa el renglón entero.
                sizes="(max-width: 1099px) 100vw, 40vw"
              />
              <div className="cuerpo">
                {e.muestra ? (
                  <span className="ejemplo" style={{ alignSelf: 'flex-start' }}>
                    Ejemplo
                  </span>
                ) : null}
                <h3>
                  <Nombre titulo={e.titulo} />
                </h3>
                <p>
                  {e.cuando} · {[e.recinto, e.ciudad].filter(Boolean).join(', ')}
                </p>
                {e.precio !== null ? (
                  <p className="pre-p">
                    Desde <b>{precioCorto(e.precio, e.moneda)}</b>
                  </p>
                ) : null}
                <p>{e.abre ? 'La venta abre en' : 'La preventa cierra en'}</p>
                <div className="regresiva" role="timer" aria-label="Tiempo que falta">
                  {falta(e.hasta, reloj).map(([n, etiqueta]) => (
                    <div key={etiqueta}>
                      <b suppressHydrationWarning>{n}</b>
                      <small>{etiqueta}</small>
                    </div>
                  ))}
                </div>
                <Link className="btn btn-oro" href={e.href} prefetch={false}>
                  {e.abre ? 'Ver evento' : 'Entrar a la preventa'} <Ico id="flecha" />
                </Link>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
