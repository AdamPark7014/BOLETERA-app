'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Glyph } from '@/components/Glyph';
import s from './EscanerCamara.module.scss';

type Detect = (video: HTMLVideoElement) => Promise<string | null>;
type NativeDetector = new (opts?: { formats?: string[] }) => {
  detect: (src: ImageBitmapSource) => Promise<{ rawValue: string }[]>;
};

type Estado =
  | 'pidiendo'
  | 'leyendo'
  | 'sinPermiso'
  | 'sinCamara'
  | 'ocupada'
  | 'inseguro'
  | 'error';

const MENSAJES: Record<
  Exclude<Estado, 'pidiendo' | 'leyendo'>,
  { titulo: string; texto: string }
> = {
  sinPermiso: {
    titulo: 'No diste permiso a la cámara',
    texto:
      'Actívala en el candado junto a la dirección y vuelve a intentar, o escribe el folio o usa el lector USB.',
  },
  sinCamara: {
    titulo: 'Este equipo no tiene cámara',
    texto: 'Usa el lector USB (escribe solo en el buscador) o teclea el folio.',
  },
  ocupada: {
    titulo: 'La cámara está ocupada',
    texto: 'Ciérrala en la otra aplicación y vuelve a intentar, o escribe el folio.',
  },
  inseguro: {
    titulo: 'La cámara pide conexión segura',
    texto:
      'Abre la taquilla con https para usarla. Mientras, escribe el folio o usa el lector USB.',
  },
  error: {
    titulo: 'No se pudo abrir la cámara',
    texto: 'Vuelve a intentar, o escribe el folio o usa el lector USB.',
  },
};

/**
 * Lector del QR o código de barras del boleto con la cámara: el BarcodeDetector del navegador (Chrome en Android y
 * escritorio) y, donde no existe (Safari, Firefox), jsQR sobre un lienzo reducido, cargado solo cuando hace falta.
 */
export async function crearLector(): Promise<Detect> {
  const Native = (window as unknown as { BarcodeDetector?: NativeDetector }).BarcodeDetector;
  if (Native) {
    let detector: InstanceType<NativeDetector>;
    try {
      detector = new Native({ formats: ['qr_code', 'code_128', 'ean_13'] });
    } catch {
      detector = new Native();
    }
    return async (video) => (await detector.detect(video))[0]?.rawValue ?? null;
  }
  const { default: jsQR } = await import('jsqr');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    if (!ctx || !video.videoWidth) return null;
    const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data || null;
  };
}

function estadoDeError(cause: unknown): Estado {
  const name = cause instanceof DOMException ? cause.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'sinPermiso';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'sinCamara';
  if (name === 'NotReadableError') return 'ocupada';
  return 'error';
}

/** Botón «Cámara» junto al buscador; abre la vista de la cámara y entrega lo leído. */
export function EscanerCamara({
  onCodigo,
  onEscribir,
}: {
  onCodigo: (codigo: string) => void;
  /** «Escribir folio»: cierra y devuelve el foco al buscador. */
  onEscribir?: () => void;
}) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button
        type="button"
        className={s.boton}
        onClick={() => setAbierto(true)}
        aria-label="Escanear con la cámara"
        title="Escanear con la cámara"
      >
        <Glyph name="scan" size={22} />
        <span>Cámara</span>
      </button>
      {abierto ? (
        <VistaCamara
          onCerrar={() => setAbierto(false)}
          onCodigo={(c) => {
            setAbierto(false);
            onCodigo(c);
          }}
          onEscribir={() => {
            setAbierto(false);
            onEscribir?.();
          }}
        />
      ) : null}
    </>
  );
}

function VistaCamara({
  onCerrar,
  onCodigo,
  onEscribir,
}: {
  onCerrar: () => void;
  onCodigo: (codigo: string) => void;
  onEscribir: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [estado, setEstado] = useState<Estado>('pidiendo');
  const [intento, setIntento] = useState(0);
  const cb = useRef(onCodigo);
  cb.current = onCodigo;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let parado = false;
    let leyendo = false;
    let ultimo = 0;

    async function arrancar() {
      if (!window.isSecureContext) return setEstado('inseguro');
      if (!navigator.mediaDevices?.getUserMedia) return setEstado('sinCamara');
      setEstado('pidiendo');
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
      } catch (cause) {
        if (!parado) setEstado(estadoDeError(cause));
        return;
      }
      if (parado) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        /* el atributo autoplay lo resuelve */
      }
      let detect: Detect;
      try {
        detect = await crearLector();
      } catch {
        if (!parado) setEstado('error');
        return;
      }
      if (parado) return;
      setEstado('leyendo');
      const tick = () => {
        if (parado) return;
        raf = requestAnimationFrame(tick);
        const v = videoRef.current;
        const ahora = performance.now();
        if (!v || v.readyState < 2 || leyendo || ahora - ultimo < 140) return;
        ultimo = ahora;
        leyendo = true;
        detect(v)
          .then((valor) => {
            if (valor && !parado) {
              parado = true;
              navigator.vibrate?.(60);
              cb.current(valor);
            }
          })
          .catch(() => undefined)
          .finally(() => {
            leyendo = false;
          });
      };
      raf = requestAnimationFrame(tick);
    }

    void arrancar();
    return () => {
      parado = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [intento]);

  // Esc cierra; la vista se cierra sola si la pestaña se oculta (la cámara no queda encendida).
  const cerrar = useCallback(() => onCerrar(), [onCerrar]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cerrar();
    };
    const onVis = () => {
      if (document.visibilityState === 'hidden') cerrar();
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [cerrar]);

  const falla = estado !== 'pidiendo' && estado !== 'leyendo' ? MENSAJES[estado] : null;

  return (
    <div className={s.capa} role="dialog" aria-modal="true" aria-label="Escanear con la cámara">
      <div className={s.caja}>
        <div className={s.cabeza}>
          <p className={s.titulo}>Escanear boleto</p>
          <button type="button" className={s.cerrar} aria-label="Cerrar cámara" onClick={cerrar}>
            ×
          </button>
        </div>
        {falla ? (
          <div className={s.falla} role="alert">
            <p className={s.fallaTitulo}>{falla.titulo}</p>
            <p className={s.fallaTexto}>{falla.texto}</p>
            <div className={s.fallaAcciones}>
              {estado !== 'sinCamara' && estado !== 'inseguro' ? (
                <button type="button" className={s.sec} onClick={() => setIntento((n) => n + 1)}>
                  Reintentar
                </button>
              ) : null}
              <button type="button" className={s.oro} onClick={onEscribir}>
                Escribir folio
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className={s.visor}>
              <video ref={videoRef} className={s.video} autoPlay muted playsInline />
              <span className={s.marco} aria-hidden="true" />
            </div>
            <p className={s.ayuda} role="status">
              {estado === 'pidiendo'
                ? 'Abriendo la cámara…'
                : 'Apunta al QR o al código de barras del boleto'}
            </p>
            <button type="button" className={s.sec} onClick={onEscribir}>
              Escribir folio
            </button>
          </>
        )}
      </div>
    </div>
  );
}
