import type { ReactNode } from 'react';

// Glifos que el catálogo de V4Icon no trae (cubo, bote, copiar, silla de ruedas, lupa con signo, pantalla completa).
// Mismo trazo que los demás: 1.75 de grosor en rejilla de 20, hereda el color del texto.
function Trazo({ size = 20, children }: { size?: number; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function IconoCubo({ size }: { size?: number }) {
  return (
    <Trazo size={size}>
      <path d="M10 2.5 16.5 6v8L10 17.5 3.5 14V6L10 2.5Z" />
      <path d="M3.5 6 10 9.5 16.5 6M10 9.5v8" />
    </Trazo>
  );
}
export function IconoBote({ size }: { size?: number }) {
  return (
    <Trazo size={size}>
      <path d="M3.5 5.5h13M8 5.5V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5M5 5.5l.7 10a1.5 1.5 0 0 0 1.5 1.4h5.6a1.5 1.5 0 0 0 1.5-1.4l.7-10M8.5 9v5M11.5 9v5" />
    </Trazo>
  );
}
export function IconoCopiar({ size }: { size?: number }) {
  return (
    <Trazo size={size}>
      <rect x="7" y="7" width="9.5" height="9.5" rx="2" />
      <path d="M13 7V5.5A1.5 1.5 0 0 0 11.5 4h-6A1.5 1.5 0 0 0 4 5.5v6A1.5 1.5 0 0 0 5.5 13H7" />
    </Trazo>
  );
}
export function IconoAccesible({ size }: { size?: number }) {
  return (
    <Trazo size={size}>
      <circle cx="9" cy="3.8" r="1.4" />
      <path d="M9 6.2v5h4.2l1.8 4.3M9 8.5h3.5M7.2 8.7a4.5 4.5 0 1 0 5.6 6.1" />
    </Trazo>
  );
}
export function IconoLupaMas({ size }: { size?: number }) {
  return (
    <Trazo size={size}>
      <circle cx="8.5" cy="8.5" r="5.5" />
      <path d="m16.5 16.5-3.8-3.8M8.5 6.3v4.4M6.3 8.5h4.4" />
    </Trazo>
  );
}
export function IconoLupaMenos({ size }: { size?: number }) {
  return (
    <Trazo size={size}>
      <circle cx="8.5" cy="8.5" r="5.5" />
      <path d="m16.5 16.5-3.8-3.8M6.3 8.5h4.4" />
    </Trazo>
  );
}
export function IconoPantalla({ size }: { size?: number }) {
  return (
    <Trazo size={size}>
      <path d="M3.5 7.5v-3a1 1 0 0 1 1-1h3M12.5 3.5h3a1 1 0 0 1 1 1v3M16.5 12.5v3a1 1 0 0 1-1 1h-3M7.5 16.5h-3a1 1 0 0 1-1-1v-3" />
    </Trazo>
  );
}
