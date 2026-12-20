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
        Este texto todavía no es la versión definitiva. Faltan estos datos, que aparecen marcados
        como «pendiente»:
      </p>
      <ul>
        {pendientes.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </div>
  );
}
