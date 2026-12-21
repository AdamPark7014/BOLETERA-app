import Image from 'next/image';
import Link from 'next/link';
import { dinero } from '@/lib/inicio/fechas';
import { textos } from '@/lib/inicio/textos';
import type { BandaRecinto } from '@/lib/inicio/tipos';
import { Icono } from './Icono';
import { RANURAS } from './ranuras';
import styles from './inicio.module.scss';

type Vars = React.CSSProperties & Record<`--${string}`, string | number>;

/** Color de cada zona: la más cara en champaña y las demás en la rampa del matiz del evento. */
function colorZona(rango: number, h: number, k: number): string {
  if (rango === 0) return 'rgb(243 226 191)';
  const rampa = [
    [86, 68],
    [72, 56],
    [62, 46],
  ][Math.min(rango - 1, 2)]!;
  return `hsl(${h} ${Math.round(rampa[0]! * k)}% ${rampa[1]}%)`;
}

/**
 * Banda «Recinto en 3D»: las zonas del recinto del evento con su precio final más bajo y los lugares libres, y el
 * botón que abre el mapa. Solo se dibuja si el evento trae al menos dos zonas con precio. Las dos imágenes son
 * provisionales y viven en `ranuras.ts`.
 */
export function Banda3D({ banda }: { banda: BandaRecinto }) {
  const t = textos();
  const { evento, recinto, zonas } = banda;
  const vars: Vars = { '--ev-h': banda.hue };
  return (
    <section className={styles.band3d} aria-labelledby="inicio-recinto" style={vars}>
      <div className={styles.bMedia} aria-hidden="true">
        <Image
          className={styles.bAerea}
          src={RANURAS.recintoAerea.src}
          width={RANURAS.recintoAerea.ancho}
          height={RANURAS.recintoAerea.alto}
          sizes="(max-width: 720px) 100vw, 80vw"
          alt=""
        />
      </div>
      <div className={`${styles.wrap} ${styles.bIn}`}>
        <div className={`${styles.bTx} ${styles.rv}`} data-rv>
          <p className={`${styles.kick} ${styles.kickGold}`}>{t.recintoEn3d}</p>
          <h2 id="inicio-recinto" className={styles.h2}>
            {t.recintoTitulo1}
            <br />
            {t.recintoTitulo2}
          </h2>
          <p className={styles.lead}>{t.recintoTexto}</p>
          <ul className={styles.zonas} aria-label={t.zonasAria(recinto)}>
            {zonas.map((z) => (
              <li key={z.nombre}>
                <i
                  style={{ '--z': colorZona(z.rango, banda.hue, evento.tono.k) } as Vars}
                  aria-hidden="true"
                />
                <b>{z.nombre}</b>
                <span className={styles.zl}>{z.libres === null ? '' : t.libres(z.libres)}</span>
                <span className={styles.zp}>{dinero(z.precio, evento.moneda)}</span>
              </li>
            ))}
          </ul>
          <div className={styles.bCta}>
            <Link
              className={`${styles.btn} ${styles.btnChamp} ${styles.btnLg}`}
              href={`${evento.href}#zonas-title`}
            >
              {t.probarCon(recinto)}
              <Icono nombre="arrow-right-bold" tam={18} />
            </Link>
          </div>
        </div>
        <figure className={`${styles.bSeat} ${styles.rv}`} data-rv>
          <Image
            src={RANURAS.recintoAsiento.src}
            width={RANURAS.recintoAsiento.ancho}
            height={RANURAS.recintoAsiento.alto}
            sizes="290px"
            alt={t.vistaDesdeAsientoAlt}
          />
          <figcaption>
            <span>
              <Icono nombre="eye" tam={16} />
              {t.vistaDesde}
            </span>
          </figcaption>
        </figure>
      </div>
    </section>
  );
}
