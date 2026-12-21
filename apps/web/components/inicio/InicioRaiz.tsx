import { fuentesInicio } from './fuentes';
import { ScriptTema } from './ScriptTema';
import { textos } from '@/lib/inicio/textos';
import styles from './inicio.module.scss';

/** Fondo y tipografía propios del Inicio, a pantalla completa. Todo lo demás cuelga de aquí. */
export function InicioRaiz({ children }: { children: React.ReactNode }) {
  const t = textos();
  return (
    <div className={`${fuentesInicio} ${styles.root}`}>
      <ScriptTema />
      <a className={styles.skip} href="#contenido">
        {t.saltar}
      </a>
      {children}
    </div>
  );
}
