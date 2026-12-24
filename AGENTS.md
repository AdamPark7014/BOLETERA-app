## Git: SOLO `main` (regla dura, va antes que todo lo demás)

Adam es el único programador. Este repo tiene **una sola rama: `main`**, para Claude, Cursor (editor, CLI y
Cloud/Background Agents), Grok y cualquier otro agente.

- Flujo: `git pull --rebase origin main` → cambios pequeños → **verificaciones en verde** (`pnpm run lint && pnpm run format:check && pnpm run check-types && pnpm run test`) → commit con la
  línea `Agente: <quién>` → `git pull --rebase origin main` → `git push origin main`.
- **Nunca**: ramas (`git branch X`, `git checkout -b`, `git switch -c`), worktrees, PRs (`gh pr create` o el PR
  automático de los Cloud Agents), push a otra rama ni `--force`.
- **Cloud/Background Agents de Cursor:** si la plataforma te pone en una rama `cursor/…`, no abras PR. Al terminar:
  `git fetch origin main && git rebase origin/main`, verificaciones, `git push origin HEAD:main` y borra tu rama remota.
  Si no puedes llegar a `main`, detente y deja un resumen; no dejes la rama ni el PR vivos.
- Si aparece otra rama: si sirve y pasa las verificaciones, fusiónala a `main` y bórrala (local y remota) en el mismo turno.
- Cambios visuales notables: mockup y visto bueno de Adam primero. Un cambio de texto no cambia lógica ni esconde
  errores del servidor. Nada de datos personales ni secretos en el repo.
- Deploy solo desde `main`, con verificaciones en verde. Única excepción: Adam pide una rama por su nombre.

Regla completa: `.cursor/rules/git-solo-main.mdc` y `C:\dev\scripts\ai-os\GIT-SOLO-MAIN.md`.

# Antes de nada: protocolo de relevo

Desde el 16-12-2026 este repo se trabaja **solo con Claude Code**, con cualquiera de las dos cuentas de Claude de
Adam («No uses Cursor, ocúpate tú… que solo funcione con Claude, pero con mis dos cuentas»). No se lanza
`cursor-agent`, Codex ni otra IA para codificar. La cuenta que entra sigue donde quedó la otra leyendo
`BITACORA.md` (lo más nuevo arriba), `.ai/RELEVO.md` y `git log`. El agente que entra tiene prohibido reescribir
archivos desde su memoria: el disco y `git log` son la verdad.

**Arranque obligatorio, antes de leer codigo y antes de escribir:**

```
pwsh -File C:\dev\scripts\relevo\relevo.ps1 estado
```

Si hay archivos sin commitear son del turno anterior: `relevo.ps1 salvar` antes
de tocar nada.

**Cierre obligatorio:** actualiza `.ai/RELEVO.md` y ejecuta
`relevo.ps1 cerrar -Mensaje "..."`.

Reglas completas: `C:\dev\scripts\relevo\PROTOCOLO-RELEVO.md`
Estado vivo del proyecto: `.ai/RELEVO.md`

<!-- RELEVO:FIN -->

## Credenciales nunca en GitHub (Adam, 13-12-2026)

- Ninguna credencial va al repo: llaves, tokens, contraseñas, certificados, `.env` reales, keystores, cuentas sembradas ni PINs.
- Viven en local, en `C:\dev\secrets\<proyecto>`, o en un archivo ignorado por Git dentro del repo (`.env.local`, `*.local.json`).
- Al servidor llegan por SSH/scp o por los secretos de GitHub Actions, nunca en un commit. Seeders: `C:\dev\scripts\ai-os\SEEDERS-FUERA-DE-GITHUB.md`.
- En el repo solo van ejemplos vacíos (`.env.example`) y valores de prueba que digan que lo son.
- Si una llave real llega a un commit, se rota de inmediato y se avisa a Adam; no basta con borrarla en el siguiente commit.

## Sin Docker en la laptop de Adam (24-12-2026)

Adam: «no me vayas a activar Docker… me come muchísimos datos de RAM… si vas a probar algo en local, lo pruebes en un
servidor orgánico y no en Docker».

- No se abre Docker Desktop en la laptop, ni para probar ni para construir.
- Pruebas locales: API, webs y worker con Node directo en Windows, contra el Postgres 17 nativo (puerto 5432) en una base
  de prueba aparte (`blackticket_compras`). Ojo: `apps/api/src/load-env.ts` carga el `.env` de la raíz con `override`;
  una copia de prueba del API va **fuera del repo** con su `.env.local`.
- La imagen del servidor la arma GitHub Actions (`imagen-servidor.yml`, a mano, sin secretos); se baja con
  `gh run download` y se publica con `IMAGEN_TGZ=<ruta> SHA=<commit> bash infra/servidor/desplegar.sh --solo-api` y luego
  `--resto`. No se construye en el servidor.
- Antes de publicar, `desplegar.sh` se niega si el `.env` del servidor tiene variables que la copia local
  (`C:\dev\secrets\boletera\servidor\.env`) no trae: el del servidor manda.
