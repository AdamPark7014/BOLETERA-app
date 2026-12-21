/*
 * La escena como valores (`btVisor.escena`): de lo que manda la app (nombres en español) a lo que entiende el visor.
 * Sin DOM ni three: se prueba en Node.
 */
import {
  SCENE_THEME_NIGHT,
  SCENE_THEME_PAPER,
  resolveSceneTheme,
  type Venue3DSceneTheme,
  type Venue3DSceneThemeInput,
} from '../../../../packages/venue-3d/src/sceneControl';
import type { OcultarVisor, TemaEscena } from './tipos';

/** `'noche'` / `'papel'` o un objeto con valores sueltos (sobre `base`, `noche` si no se dice). Algo que no es ni una ni otra cosa da la base. */
export function escenaDesdeValores(v: unknown): Venue3DSceneTheme {
  if (v === 'papel') return SCENE_THEME_PAPER;
  if (v === 'noche' || !v || typeof v !== 'object') return SCENE_THEME_NIGHT;
  const t = v as TemaEscena;
  const base = t.base === 'papel' ? SCENE_THEME_PAPER : SCENE_THEME_NIGHT;
  const l = t.luz;
  const m = t.materiales;
  const e = t.efectos;
  const entrada: Venue3DSceneThemeInput = {
    background: t.fondo,
    fog:
      t.niebla === null
        ? null
        : t.niebla
          ? { color: t.niebla.color, near: t.niebla.cerca, far: t.niebla.lejos }
          : undefined,
    light: l && {
      ambient: l.ambiente,
      ambientSeat: l.ambienteAsiento,
      sun: l.sol && { color: l.sol.color, intensity: l.sol.intensidad, shadows: l.sol.sombra },
      fill: l.relleno && { color: l.relleno.color, intensity: l.relleno.intensidad },
      hemisphere: l.hemisferio && {
        sky: l.hemisferio.cielo,
        ground: l.hemisferio.suelo,
        groundSeat: l.hemisferio.sueloAsiento,
        intensity: l.hemisferio.intensidad,
        intensitySeat: l.hemisferio.intensidadAsiento,
      },
      houseLights: l.focosDeSala,
    },
    materials: m && {
      floor: m.piso,
      wall: m.muro,
      roof: m.techo,
      taken: m.ocupado,
      selected: m.elegido,
      dimTo: m.apagarHacia,
      zoneTone: m.tonoZonas === 'puro' ? 'pure' : m.tonoZonas === 'sobrio' ? 'night' : undefined,
    },
    effects: e && {
      bloom: e.brillo,
      vignette: e.vineta,
      ao: e.oclusion,
      filmicTone: e.tonoFilmico,
    },
  };
  return resolveSceneTheme(entrada, base);
}

/** `ocultar({mastil, marcador, aroCercano})` → las banderas del visor. Lo que no se nombra (o no es `true`) se muestra. */
export function ocultarDesdeValores(v: unknown): {
  mast: boolean;
  scoreboard: boolean;
  nearHoop: boolean;
} {
  const o = (v && typeof v === 'object' ? v : {}) as OcultarVisor;
  return {
    mast: o.mastil === true,
    scoreboard: o.marcador === true,
    nearHoop: o.aroCercano === true,
  };
}
