import { SCRIPT_TEMA } from './tema';

/** Corre antes de pintar: pone el tema guardado y la marca `bt-js`. Sin esto el tema parpadearía de claro a oscuro. */
export function ScriptTema() {
  return <script dangerouslySetInnerHTML={{ __html: SCRIPT_TEMA }} />;
}
