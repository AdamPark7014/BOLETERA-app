// Módulos sin tipos propios que usa el visor móvil.
declare module '*.ttf' {
  const dataUrl: string;
  export default dataUrl;
}
declare module 'troika-three-text' {
  export function configureTextBuilder(config: {
    defaultFontURL?: string;
    unicodeFontsURL?: string;
    sdfGlyphSize?: number;
    textureWidth?: number;
    /** `false`: arma las letras en el hilo principal (sin worker de blob). */
    useWorker?: boolean;
  }): void;
}
// El verdadero troika, que `src/troika-seguro.ts` envuelve (ver `build.mjs`).
declare module 'troika-three-text-real' {
  export function preloadFont(
    opciones: { font?: string | null; characters?: string | string[]; sdfGlyphSize?: number },
    aviso?: () => void
  ): void;
  export function configureTextBuilder(config: Record<string, unknown>): void;
}
