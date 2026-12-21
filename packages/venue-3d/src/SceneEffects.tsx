'use client';

import {
  EffectComposer,
  Bloom,
  N8AO,
  Vignette,
  ToneMapping,
  SMAA,
} from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import type { RenderQuality } from './quality';
import type { Venue3DSceneTheme } from './sceneControl';

/**
 * Acabado de cine: brillo real en pantallas y luces (bloom), sombra de contacto entre butacas
 * (oclusión ambiental, solo en escritorio), viñeta y tono fílmico.
 */
export function SceneEffects({
  quality,
  effects,
}: {
  quality: RenderQuality;
  /** Qué efectos lleva la escena (tema). Sin él, los de siempre. */
  effects?: Venue3DSceneTheme['effects'];
}) {
  if (effects) {
    // Escena con efectos a la carta (p. ej. la clara «papel»: sin brillo, sin viñeta ni tono fílmico).
    const lista = [];
    if (effects.ao && quality === 'high')
      lista.push(
        <N8AO
          key="ao"
          halfRes
          aoRadius={0.6}
          intensity={2.2}
          distanceFalloff={0.6}
          quality="medium"
        />
      );
    if (effects.bloom)
      lista.push(
        <Bloom
          key="bloom"
          mipmapBlur
          levels={5}
          intensity={0.7}
          luminanceThreshold={quality === 'low' ? 0.85 : 0.9}
          luminanceSmoothing={0.2}
        />
      );
    if (effects.vignette && quality !== 'low')
      lista.push(<Vignette key="vignette" offset={0.3} darkness={0.42} />);
    if (effects.filmicTone)
      lista.push(<ToneMapping key="tone" mode={ToneMappingMode.ACES_FILMIC} />);
    if (quality !== 'low') lista.push(<SMAA key="smaa" />);
    return <EffectComposer multisampling={0}>{lista}</EffectComposer>;
  }
  if (quality === 'low') {
    return (
      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur levels={5} intensity={0.7} luminanceThreshold={0.85} luminanceSmoothing={0.2} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      </EffectComposer>
    );
  }
  if (quality === 'medium') {
    return (
      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur levels={5} intensity={0.7} luminanceThreshold={0.9} luminanceSmoothing={0.2} />
        <Vignette offset={0.3} darkness={0.42} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        <SMAA />
      </EffectComposer>
    );
  }
  return (
    <EffectComposer multisampling={0}>
      <N8AO halfRes aoRadius={0.6} intensity={2.2} distanceFalloff={0.6} quality="medium" />
      <Bloom mipmapBlur levels={5} intensity={0.7} luminanceThreshold={0.9} luminanceSmoothing={0.2} />
      <Vignette offset={0.3} darkness={0.42} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <SMAA />
    </EffectComposer>
  );
}
