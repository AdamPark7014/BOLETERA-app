// Página de recinto (maqueta recinto.html): el plano de su visor 3D, sus eventos, cómo llegar con los datos que
// tenga y los demás recintos de la ciudad. Lo que el recinto no ha publicado (servicios, pasados) no sale.

import Link from 'next/link';
import { FollowButton } from '@/components/FollowButton';
import { renderRecinto } from '@/components/tienda/recintos';
import { onePerEvent } from '@/lib/event-dates';
import { numero } from '@/lib/inicio/fechas';
import { recintosContados } from '@/lib/tienda/conteos';
import { facetasDeBusqueda, intentar } from '@/lib/tienda/grande-cargar';
import { hrefCiudad, imagenRecinto, plegar, tarjetaDe, type EventoApi } from '@/lib/tienda/portada';
import { PaginaGrande } from './CabezaGrande';
import { Ico, type NombreIcono } from './iconos';
import {
  Bloque,
  Cabecera,
  conImagenDeRecinto,
  TarjetasRecinto,
  Ver,
  type RecintoApi,
} from './PaginaListas';
import { PestanasEventos } from './PestanasEventos';

export type RecintoDetalle = {
  id: string;
  slug: string;
  name: string;
  description?: string | null;
  address: string;
  city: string;
  state: string;
  postalCode?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  phone?: string | null;
  website?: string | null;
  image?: string | null;
  boxOfficeHours?: string | null;
  totalCapacity?: number;
  events: (EventoApi & { series?: { id: string; dateCount?: number } | null })[];
};

export async function PaginaRecinto({ recinto }: { recinto: RecintoDetalle }) {
  const ahora = new Date();
  const imagen = imagenRecinto({
    ...recinto,
    render: renderRecinto(recinto.name, '')?.ancha ?? null,
  });
  const eventos = onePerEvent(recinto.events).map((e) =>
    tarjetaDe({ ...e, venue: { ...e.venue, name: recinto.name, city: recinto.city } }, ahora)
  );
  const [deLaCiudad, facetas] = await Promise.all([
    intentar<RecintoApi[]>(`/discovery/venues?city=${encodeURIComponent(recinto.city)}`),
    facetasDeBusqueda(),
  ]);
  const otros = conImagenDeRecinto(
    recintosContados(deLaCiudad ?? [], facetas).filter((r) => r.slug !== recinto.slug)
  ).slice(0, 4);
  const mapa =
    recinto.latitude != null && recinto.longitude != null
      ? `${recinto.latitude},${recinto.longitude}`
      : `${recinto.name} ${recinto.address} ${recinto.city}`;
  const datos = [
    {
      icono: 'pin',
      titulo: 'Dirección',
      texto: [recinto.address, recinto.postalCode ? `CP ${recinto.postalCode}` : '', recinto.city]
        .filter(Boolean)
        .join(' · '),
      enlace: {
        href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapa)}`,
        texto: 'Cómo llegar',
      },
    },
    recinto.boxOfficeHours
      ? { icono: 'reloj', titulo: 'Taquilla', texto: recinto.boxOfficeHours }
      : null,
    recinto.phone
      ? {
          icono: 'persona',
          titulo: 'Teléfono',
          texto: recinto.phone,
          enlace: { href: `tel:${recinto.phone.replace(/[^\d+]/g, '')}`, texto: 'Llamar' },
        }
      : null,
    recinto.website
      ? {
          icono: 'estrella',
          titulo: 'Sitio del recinto',
          texto: recinto.website.replace(/^https?:\/\//, '').replace(/\/$/, ''),
          enlace: { href: recinto.website, texto: 'Abrir sitio' },
        }
      : null,
  ].filter((x) => x !== null) as {
    icono: NombreIcono;
    titulo: string;
    texto: string;
    enlace?: { href: string; texto: string };
  }[];
  const aforo = recinto.totalCapacity ? `${numero(recinto.totalCapacity)} lugares` : '';
  const estado =
    recinto.state && plegar(recinto.state) !== plegar(recinto.city) ? `, ${recinto.state}` : '';

  return (
    <PaginaGrande ciudad={null} muestra={eventos.some((e) => e.muestra)}>
      <Cabecera
        ruta={[{ texto: recinto.city, href: hrefCiudad(recinto.city) }, { texto: recinto.name }]}
        kicker={
          <>
            <Ico id="cubo" />
            Recinto
            {recinto.events.length && recinto.events.every((e) => e.isSample) ? (
              <span className="ejemplo">Ejemplo</span>
            ) : null}
          </>
        }
        titulo={recinto.name}
        bajada={[
          `${recinto.city}${estado}`,
          aforo,
          eventos.length
            ? `${eventos.length} ${eventos.length === 1 ? 'evento' : 'eventos'} a la venta`
            : '',
        ]
          .filter(Boolean)
          .join(' · ')}
        claseLado="l-hero-plano"
        lado={
          imagen ? (
            // eslint-disable-next-line @next/next/no-img-element -- render o captura propia en webp
            <img src={imagen.imagen} alt="" decoding="async" fetchPriority="high" />
          ) : null
        }
      >
        <div className="l-acciones">
          {eventos.length ? (
            <a className="btn btn-oro btn-gr" href="#eventos">
              Ver eventos <Ico id="flecha" />
            </a>
          ) : null}
          {imagen?.tresD ? (
            <a className="btn btn-linea btn-gr" href="#plano">
              <Ico id="cubo" />
              Plano del recinto
            </a>
          ) : null}
          <FollowButton
            kind="VENUE"
            targetId={recinto.id}
            name={recinto.name}
            clase="btn btn-linea btn-gr"
            icono={<Ico id="campana" />}
          />
        </div>
      </Cabecera>

      {imagen?.tresD ? (
        <Bloque
          id="plano"
          titulo="Plano del recinto"
          sub="Capturas de nuestro visor 3D. Ábrelo para girar el recinto y ver sus zonas."
        >
          <div className="l-plano-caja">
            <figure className="l-lienzo">
              {/* eslint-disable-next-line @next/next/no-img-element -- captura propia del visor */}
              <img
                src={imagen.imagen}
                alt={`Vista en 3D de ${recinto.name}`}
                loading="lazy"
                decoding="async"
              />
              <figcaption>
                <b>3D de frente</b>
              </figcaption>
            </figure>
            <p className="l-nota">
              <Link className="btn btn-oro" href={`/venues/${recinto.slug}/3d`} prefetch={false}>
                <Ico id="cubo" />
                Abrir el plano en 3D
              </Link>
            </p>
            <p className="l-nota">La distribución cambia en cada evento.</p>
          </div>
        </Bloque>
      ) : null}

      <Bloque
        id="eventos"
        titulo="Próximos eventos"
        sub={
          eventos.length
            ? `${eventos.length} ${eventos.length === 1 ? 'evento' : 'eventos'} en este recinto.`
            : undefined
        }
      >
        {eventos.length ? (
          <PestanasEventos eventos={eventos} />
        ) : (
          <p className="l-nada">Este recinto no tiene funciones anunciadas por ahora.</p>
        )}
      </Bloque>

      <Bloque titulo="Cómo llegar">
        <div className="l-servicios">
          {datos.map((x) => (
            <div key={x.titulo}>
              <Ico id={x.icono} />
              <h3>{x.titulo}</h3>
              <p>{x.texto}</p>
              {x.enlace ? (
                <a
                  className="ver"
                  href={x.enlace.href}
                  {...(x.enlace.href.startsWith('http')
                    ? { target: '_blank', rel: 'noreferrer' }
                    : {})}
                >
                  {x.enlace.texto}
                </a>
              ) : null}
            </div>
          ))}
        </div>
      </Bloque>

      {recinto.description ? (
        <Bloque titulo="Sobre el recinto">
          <div className="l-sobre">
            <p className="l-entrada">{recinto.description}</p>
          </div>
        </Bloque>
      ) : null}

      {otros.length ? (
        <Bloque
          titulo={`Otros recintos en ${recinto.city}`}
          extra={<Ver href={hrefCiudad(recinto.city)} texto="Ver la ciudad" />}
        >
          <TarjetasRecinto lista={otros} />
        </Bloque>
      ) : null}
    </PaginaGrande>
  );
}
