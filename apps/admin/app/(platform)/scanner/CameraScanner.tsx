'use client';

import { useEffect, useRef, useState } from 'react';
import { TicketButton } from '@boletera/ui';
import styles from './scanner.module.scss';

type Props = {
  onScan: (text: string) => void;
  disabled?: boolean;
};

type Detect = (video: HTMLVideoElement) => Promise<string | null>;

type NativeDetector = new (opts?: { formats?: string[] }) => {
  detect: (src: ImageBitmapSource) => Promise<{ rawValue: string }[]>;
};

/**
 * Lector de QR: el BarcodeDetector del navegador (Chrome en Android) y, donde no existe (Safari en iPhone,
 * Firefox), jsQR sobre un lienzo reducido. jsQR se carga solo cuando hace falta.
 */
async function crearLector(): Promise<Detect> {
  const Native = (window as unknown as { BarcodeDetector?: NativeDetector }).BarcodeDetector;
  if (Native) {
    const detector = new Native({ formats: ['qr_code'] });
    return async (video) => {
      const codes = await detector.detect(video);
      return codes[0]?.rawValue ?? null;
    };
  }

  const { default: jsQR } = await import('jsqr');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    if (!ctx || !video.videoWidth) return null;
    // 640 px de lado mayor basta para un QR en pantalla o impreso y mantiene la lectura fluida en teléfonos.
    const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data || null;
  };
}

export function CameraScanner({ onScan, disabled }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [active, setActive] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!active || disabled) return;
    let stream: MediaStream | null = null;
    let raf = 0;
    let pause = 0;
    let stopped = false;
    let last = { code: '', at: 0 };

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const detect = await crearLector();
        const tick = async () => {
          if (stopped) return;
          const video = videoRef.current;
          if (!video || video.readyState < 2) {
            raf = requestAnimationFrame(tick);
            return;
          }
          try {
            const value = await detect(video);
            // Lectura continua, como los escáneres de puerta (capataz 19-12): la cámara sigue encendida, el
            // mismo código no se repite en 3 s y entre lecturas hay una pausa de 1.5 s para ver el veredicto.
            if (value && (value !== last.code || Date.now() - last.at > 3000)) {
              last = { code: value, at: Date.now() };
              onScan(value);
              pause = window.setTimeout(() => {
                raf = requestAnimationFrame(tick);
              }, 1500);
              return;
            }
          } catch {
            /* un cuadro que no se pudo leer: se sigue con el siguiente */
          }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'No se pudo acceder a la cámara');
        setActive(false);
      }
    }

    void start();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(pause);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [active, disabled, onScan]);

  return (
    <div className={styles.camera}>
      <TicketButton
        variant="secondary"
        onClick={() => setActive((current) => !current)}
        disabled={disabled}
      >
        {active ? 'Detener cámara' : 'Escanear con cámara'}
      </TicketButton>
      {error ? (
        <p className={styles.cameraNote}>{error}</p>
      ) : disabled && !active ? (
        <p className={styles.cameraHint}>Elige la función arriba para abrir la cámara.</p>
      ) : null}
      {active ? <video ref={videoRef} className={styles.video} playsInline muted /> : null}
    </div>
  );
}
