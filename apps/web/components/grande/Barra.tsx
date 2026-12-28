'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { tabBarShown } from '@/components/TabBar';
import { getStoredUser } from '@/lib/auth';
import type { Foto as FotoDeEvento } from '@/lib/inicio/tipos';
import { Foto } from './Foto';
import { Ico, type NombreIcono } from './iconos';
import { ListaSugerencias, useSugerencias } from './Sugerencias';
import { categoriaDe, enOrdenDeMenu, hrefBuscar, hrefCategoria } from './nombres';

export type CategoriaBarra = {
  clave: string;
  generos: string[];
  destacado: {
    href: string;
    titulo: string;
    linea: string;
    muestra: boolean;
    foto: FotoDeEvento;
  } | null;
};

export type CiudadBarra = { nombre: string; cuenta: number };

export function Logo() {
  return (
    <Link href="/" className="logo" aria-label="Black Ticket, inicio">
      <b aria-hidden="true">Black</b>
      <span aria-hidden="true">★ TICKET ★</span>
    </Link>
  );
}

const CORTO: Record<string, string> = { 'Ciudad de México': 'CDMX' };

export function Barra({
  pagina,
  categorias: sinOrden,
  ciudades,
  ciudad,
  secciones,
  tira = pagina === 'portada',
}: {
  pagina: 'portada' | 'interior';
  categorias: CategoriaBarra[];
  ciudades: CiudadBarra[];
  ciudad: string | null;
  /** Anclas que existen en la portada: el menú no apunta a secciones escondidas. */
  secciones: string[];
  /** La fila de categorías bajo el logo en teléfono y tableta (la ficha no la lleva). */
  tira?: boolean;
}) {
  const router = useRouter();
  const ruta = usePathname() ?? '/';
  const categorias = enOrdenDeMenu(sinOrden);
  const [solido, setSolido] = useState(pagina === 'interior');
  const [pasado, setPasado] = useState(false);
  const [mega, setMega] = useState<string | null>(null);
  const [ciudadAbierta, setCiudadAbierta] = useState(false);
  const [busca, setBusca] = useState(false);
  const [texto, setTexto] = useState('');
  const [verSugerencias, setVerSugerencias] = useState(false);
  const sugeridos = useSugerencias(texto);
  const [cajon, setCajon] = useState(false);
  const [conSesion, setConSesion] = useState(false);
  const reloj = useRef<number>(0);
  const cabeza = useRef<HTMLElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const cerrarCajon = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLButtonElement>(null);

  useEffect(() => setConSesion(Boolean(getStoredUser())), [ruta]);

  useEffect(() => {
    const pintar = () => {
      setSolido(pagina === 'interior' || window.scrollY > 24);
      const b = document.getElementById('buscador');
      setPasado(!b || window.scrollY > b.offsetTop);
    };
    pintar();
    window.addEventListener('scroll', pintar, { passive: true });
    return () => window.removeEventListener('scroll', pintar);
  }, [pagina]);

  useEffect(() => {
    const fuera = (ev: MouseEvent) => {
      if (cabeza.current?.contains(ev.target as Node)) return;
      setMega(null);
      setCiudadAbierta(false);
      setBusca(false);
      setVerSugerencias(false);
    };
    const escape = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      setMega(null);
      setCiudadAbierta(false);
      setBusca(false);
      setVerSugerencias(false);
      setCajon(false);
    };
    document.addEventListener('click', fuera);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('click', fuera);
      document.removeEventListener('keydown', escape);
    };
  }, []);

  useEffect(() => {
    if (!cajon) return;
    const boton = menu.current;
    document.body.style.overflow = 'hidden';
    cerrarCajon.current?.focus();
    return () => {
      document.body.style.overflow = '';
      boton?.focus();
    };
  }, [cajon]);

  useEffect(() => {
    if (busca) campo.current?.focus();
  }, [busca]);

  const abrirMega = (clave: string) => {
    window.clearTimeout(reloj.current);
    setMega(clave);
    setCiudadAbierta(false);
  };
  const soltarMega = () => {
    reloj.current = window.setTimeout(() => setMega(null), 180);
  };

  const buscar = (e: FormEvent) => {
    e.preventDefault();
    const q = campo.current?.value.trim() ?? '';
    setBusca(false);
    setVerSugerencias(false);
    campo.current?.blur();
    router.push(hrefBuscar({ q }));
  };

  const ancla = (id: string) => (pagina === 'portada' ? `#${id}` : `/#${id}`);
  const hay = (id: string) => secciones.includes(id);
  const nombreCiudad = ciudad ? (CORTO[ciudad] ?? ciudad) : 'México';
  const item = (href: string, icono: NombreIcono, texto: string, activa = false) => (
    <Link href={href} aria-current={activa ? 'page' : undefined}>
      <Ico id={icono} />
      {texto}
    </Link>
  );

  return (
    <>
      <a className="saltar" href="#contenido">
        Saltar al contenido
      </a>
      <header
        ref={cabeza}
        className={`hdr${solido || mega ? ' solido' : ''}${pasado ? ' pasado' : ''}`}
        data-site-header=""
      >
        <div className="hdr-in">
          <Logo />
          <nav className="nav" aria-label="Categorías">
            {categorias.map((c) => (
              <div
                key={c.clave}
                className={mega === c.clave ? 'abierto' : undefined}
                onMouseEnter={() => abrirMega(c.clave)}
                onMouseLeave={soltarMega}
                onFocus={() => abrirMega(c.clave)}
              >
                <Link
                  href={hrefCategoria(c.clave)}
                  aria-haspopup="true"
                  aria-expanded={mega === c.clave}
                  onClick={() => setMega(null)}
                >
                  {categoriaDe(c.clave).nombre}
                </Link>
              </div>
            ))}
          </nav>
          <form
            className={busca ? 'hdr-busca abierta' : 'hdr-busca'}
            role="search"
            aria-label="Buscar en la tienda"
            action="/buscar"
            onSubmit={buscar}
          >
            <label className="hdr-buscar">
              <Ico id="lupa" />
              <input
                ref={campo}
                name="q"
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                placeholder="Busca artista, evento o recinto"
                aria-label="Busca artista, evento o recinto"
                aria-controls="sug-barra"
                onChange={(e) => {
                  setTexto(e.target.value);
                  setVerSugerencias(true);
                }}
                onFocus={() => setVerSugerencias(true)}
              />
            </label>
            <button
              type="button"
              className="hdr-ic lupa"
              aria-label="Buscar"
              aria-expanded={busca}
              onClick={() => setBusca((v) => !v)}
            >
              <Ico id="lupa" />
            </button>
            <div
              id="sug-barra"
              className={
                verSugerencias && sugeridos
                  ? 'sugerencias en-barra abierto'
                  : 'sugerencias en-barra'
              }
            >
              {verSugerencias && sugeridos ? (
                <ListaSugerencias
                  datos={sugeridos}
                  alElegir={() => {
                    setVerSugerencias(false);
                    setBusca(false);
                    campo.current?.blur();
                  }}
                />
              ) : null}
            </div>
          </form>
          <div className="hdr-der">
            <div className="hdr-ciudad">
              <button
                type="button"
                className="hdr-ic ciudad"
                aria-expanded={ciudadAbierta}
                aria-label={`Cambiar ciudad. Ciudad actual: ${ciudad ?? 'todo México'}`}
                onClick={() => {
                  setMega(null);
                  setCiudadAbierta((v) => !v);
                }}
              >
                <Ico id="pin" />
                <span>{nombreCiudad}</span>
              </button>
              {ciudadAbierta ? (
                <ul>
                  <li>
                    <Link href="/" onClick={() => setCiudadAbierta(false)}>
                      Todo México
                    </Link>
                  </li>
                  {ciudades.map((c) => (
                    <li key={c.nombre}>
                      <Link
                        href={`/?city=${encodeURIComponent(c.nombre)}`}
                        aria-current={c.nombre === ciudad ? 'true' : undefined}
                        onClick={() => setCiudadAbierta(false)}
                      >
                        {c.nombre}
                        <small>{c.cuenta}</small>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            <Link className="hdr-ic cuenta" href="/cuenta" aria-label="Mis boletos">
              <Ico id="boleto" />
              <span className="txt">Mis boletos</span>
            </Link>
            <Link
              className="hdr-ic mi-cuenta"
              href={conSesion ? '/cuenta?tab=datos' : '/login'}
              aria-label={conSesion ? 'Mi cuenta' : 'Entrar'}
            >
              <Ico id="persona" />
              <span className="txt">{conSesion ? 'Mi cuenta' : 'Entrar'}</span>
            </Link>
            <button
              ref={menu}
              type="button"
              className="hdr-ic hdr-menu"
              aria-label="Abrir menú"
              aria-haspopup="dialog"
              aria-controls="menu-tienda"
              aria-expanded={cajon}
              onClick={() => setCajon(true)}
            >
              <Ico id="menu" />
            </button>
          </div>
        </div>
        {tira ? (
          <nav className="tira" aria-label="Categorías" data-scroll-x>
            {categorias.map((c) => (
              <Link key={c.clave} href={hrefCategoria(c.clave)}>
                <Ico id={categoriaDe(c.clave).icono} />
                {categoriaDe(c.clave).nombre}
              </Link>
            ))}
          </nav>
        ) : null}
        {categorias.map((c) => {
          const d = categoriaDe(c.clave);
          return (
            <div
              key={c.clave}
              className={mega === c.clave ? 'mega abierto' : 'mega'}
              onMouseEnter={() => window.clearTimeout(reloj.current)}
              onMouseLeave={soltarMega}
              onClick={(e) => {
                if ((e.target as Element).closest('a')) setMega(null);
              }}
            >
              <div>
                {c.generos.length ? (
                  <>
                    <h4>{d.nombre} por tipo</h4>
                    <ul>
                      {c.generos.slice(0, 8).map((g) => (
                        <li key={g}>
                          <Link href={hrefBuscar({ category: c.clave, genre: g })} prefetch={false}>
                            {g}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <>
                    <h4>{d.nombre}</h4>
                    <ul>
                      <li>
                        <Link href={hrefCategoria(c.clave)}>Ver todo</Link>
                      </li>
                    </ul>
                  </>
                )}
              </div>
              <div>
                <h4>Por ciudad</h4>
                <ul>
                  {ciudades.slice(0, 6).map((ci) => (
                    <li key={ci.nombre}>
                      <Link
                        href={hrefBuscar({ category: c.clave, city: ci.nombre })}
                        prefetch={false}
                      >
                        {d.nombre} en {CORTO[ci.nombre] ?? ci.nombre}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
              {c.destacado && mega === c.clave ? (
                <Link className="destacado" href={c.destacado.href}>
                  <Foto foto={c.destacado.foto} titulo={c.destacado.titulo} sizes="420px" />
                  <div className="t">
                    {c.destacado.muestra ? <span className="ejemplo">Ejemplo</span> : null}
                    <h3 style={{ fontSize: '1.8rem', margin: '.5rem 0 .25rem' }}>
                      {c.destacado.titulo}
                    </h3>
                    <p style={{ color: '#e6e1d6' }}>{c.destacado.linea}</p>
                  </div>
                </Link>
              ) : null}
            </div>
          );
        })}
      </header>

      <div className={cajon ? 'cajon abierto' : 'cajon'}>
        <div className="cajon-velo" onClick={() => setCajon(false)} />
        <div
          id="menu-tienda"
          className="cajon-pan"
          role="dialog"
          aria-modal="true"
          aria-label="Menú"
          onClick={(e) => {
            if ((e.target as Element).closest('a')) setCajon(false);
          }}
        >
          <div className="top">
            <Logo />
            <button
              ref={cerrarCajon}
              type="button"
              className="hdr-ic"
              aria-label="Cerrar menú"
              onClick={() => setCajon(false)}
            >
              <Ico id="x" />
            </button>
          </div>
          {categorias.map((c) => (
            <Link key={c.clave} href={hrefCategoria(c.clave)} prefetch={false}>
              <Ico id={categoriaDe(c.clave).icono} />
              <span>
                {categoriaDe(c.clave).nombre}
                <small>{c.generos.slice(0, 3).join(' · ')}</small>
              </span>
            </Link>
          ))}
          {hay('calendario') ? (
            <Link href={ancla('calendario')} className="solo-ancho-enlace">
              <Ico id="cal" />
              <span>Calendario</span>
            </Link>
          ) : null}
          <Link href="/buscar" prefetch={false}>
            <Ico id="lupa" />
            <span>Todos los eventos</span>
          </Link>
          {hay('recintos') ? (
            <Link href="/venues" prefetch={false}>
              <Ico id="cubo" />
              <span>Recintos en 3D</span>
            </Link>
          ) : null}
          <Link href="/cuenta" prefetch={false}>
            <Ico id="boleto" />
            <span>Mis boletos</span>
          </Link>
          <Link href={conSesion ? '/cuenta?tab=datos' : '/login'} prefetch={false}>
            <Ico id="persona" />
            <span>{conSesion ? 'Mi cuenta' : 'Entrar o crear cuenta'}</span>
          </Link>
          <Link href="/ayuda" prefetch={false}>
            <Ico id="ayuda" />
            <span>Ayuda</span>
          </Link>
        </div>
      </div>

      <nav className={tabBarShown(ruta) ? 'tabbar fija' : 'tabbar'} aria-label="Accesos rápidos">
        {item('/', 'casa', 'Inicio', pagina === 'portada')}
        {item('/buscar', 'lupa', 'Buscar', ruta === '/buscar')}
        {/* En la portada, solo si la sección salió: sin categorías la pestaña no llevaba a nada. */}
        {pagina === 'interior' || hay('categorias')
          ? item(ancla('categorias'), 'cuadros', 'Categorías', ruta.startsWith('/categoria/'))
          : null}
        {item('/cuenta', 'boleto', 'Mis boletos', ruta.startsWith('/cuenta'))}
      </nav>
    </>
  );
}
