/**
 * Aviso de borrador legal. Sale mientras falte algún dato del operador (lib/legal-datos.ts), también en producción:
 * antes se escondía en producción y la página enseñaba «[X]» sin explicación. Con todos los datos llenos desaparece.
 */
export function LegalDraftNotice({
  className,
  pendientes,
}: {
  className?: string;
  pendientes: string[];
}) {
  if (pendientes.length === 0) return null;
  return (
    <div className={className} role="note">
      <strong>Documento en preparación</strong>
      <p>
        Este texto todavía no es la versión definitiva. Lo que falta aparece marcado como
        «pendiente».
      </p>
      <details>
        <summary>
          {pendientes.length === 1
            ? 'Ver el dato que falta'
            : `Ver los ${pendientes.length} datos que faltan`}
        </summary>
        <ul>
          {pendientes.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}
