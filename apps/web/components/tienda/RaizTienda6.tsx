import { fuentesInicio } from '@/components/inicio/fuentes';
import { ScriptTema } from '@/components/inicio/ScriptTema';
import styles from './tienda6.module.scss';

/** Fondo, letra y tema de la tienda v6. Todas las páginas nuevas cuelgan de aquí. */
export function RaizTienda6({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${fuentesInicio} ${styles.raiz}`}>
      <ScriptTema />
      {children}
    </div>
  );
}
