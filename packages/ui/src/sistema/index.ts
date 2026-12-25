/**
 * Sistema único del panel y la taquilla (dibujo aprobado «su8»). Se importa SOLO desde pantallas detrás de
 * `SISTEMA_UNICO`: `import { Marco, Plano } from '@boletera/ui/src/sistema';`. No se exporta desde `@boletera/ui`
 * a propósito: así, apagado, no viaja nada a las pantallas de hoy.
 */
export { Butacas, Leyenda, type ButacaSistema } from './Butacas';
export { armarRejilla, type ButacaRejilla, type FilaRejilla } from './butacas-rejilla';
export { dineroCorto } from './dinero';
export { Glifo, type NombreGlifo, type PesoGlifo } from './Glifo';
export { Icono3D } from './Icono3D';
export { Marco, type Enlace, type ItemNav, type Persona } from './Marco';
export { Cabecera, Estado, Pildora } from './piezas';
export {
  Plano,
  type ButacaPlanoSistema,
  type EstadoButaca,
  type ModoPlano,
  type SeccionPlanoSistema,
  type ZonaPlanoSistema,
} from './Plano';
export {
  geometriaPlano,
  tonosPorPrecio,
  type EscenarioMapa,
  type GeometriaPlanoSistema,
} from './plano-geometria';
export { useTema, type Tema } from './tema';
