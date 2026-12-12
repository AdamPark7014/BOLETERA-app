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

/**
 * Acabado de cine: brillo real en pantallas y luces (bloom), sombra de contacto entre butacas
 * (oclusión ambiental, solo en escritorio), viñeta y tono fílmico.
 */
export function SceneEffects({ quality }: { quality: RenderQuality }) {
  if (quality === 'low') {
    return (
      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur intensity={0.7} luminanceThreshold={0.85} luminanceSmoothing={0.2} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      </EffectComposer>
    );
  }
  if (quality === 'medium') {
    return (
      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur intensity={0.95} luminanceThreshold={0.78} luminanceSmoothing={0.25} />
        <Vignette offset={0.32} darkness={0.62} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        <SMAA />
      </EffectComposer>
    );
  }
  return (
    <EffectComposer multisampling={0}>
      <N8AO halfRes aoRadius={0.6} intensity={2.2} distanceFalloff={0.6} quality="medium" />
      <Bloom mipmapBlur intensity={0.95} luminanceThreshold={0.78} luminanceSmoothing={0.25} />
      <Vignette offset={0.32} darkness={0.62} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <SMAA />
    </EffectComposer>
  );
}
