'use client';

import { useState } from 'react';
import { CodeLogin } from '@/app/login/CodeLogin';
import v from './cuenta-v5.module.scss';

/** ¿El API rechazó porque falta confirmar el correo? No es una sesión vencida: no se cierra. */
export async function pideConfirmarCorreo(res: Response): Promise<boolean> {
  if (res.status !== 403) return false;
  const body = (await res
    .clone()
    .json()
    .catch(() => null)) as { code?: string } | null;
  return body?.code === 'EMAIL_NOT_VERIFIED';
}

/**
 * Aviso de «confirma tu correo»: lo comprado con la cuenta se ve siempre; lo demás que va a ese correo, al confirmarlo
 * con un código. La sesión nueva la guarda `CodeLogin`.
 */
export function ConfirmEmailNotice({
  email,
  onVerified,
}: {
  email: string;
  onVerified: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section
      className={`${v.aviso} ${v.avisoCorreo}`}
      aria-labelledby="confirm-email-title"
      data-abierto={open ? '' : undefined}
    >
      <div>
        <h2 id="confirm-email-title">Confirma tu correo</h2>
        <p>
          {open
            ? 'Al confirmar, la contraseña que pusiste antes deja de funcionar; puedes poner una nueva en tu cuenta.'
            : 'Así ves también lo que te llegó por correo.'}
        </p>
      </div>
      {open ? (
        <div className={v.codigoEnCuenta}>
          <CodeLogin
            initialEmail={email}
            confirming
            backLabel="Ahora no"
            onBack={() => setOpen(false)}
            onDone={onVerified}
          />
        </div>
      ) : (
        <button type="button" className={v.btnLinea} onClick={() => setOpen(true)}>
          Confirmar
        </button>
      )}
    </section>
  );
}
