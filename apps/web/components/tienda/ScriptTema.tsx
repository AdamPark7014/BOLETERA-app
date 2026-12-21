import { SCRIPT_TEMA } from './tema';

/** Pone el tema guardado en <html> antes de pintar. Va en una página de servidor, una vez. */
export function ScriptTema() {
  return <script dangerouslySetInnerHTML={{ __html: SCRIPT_TEMA }} />;
}
