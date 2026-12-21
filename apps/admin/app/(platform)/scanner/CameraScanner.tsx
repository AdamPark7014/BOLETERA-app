'use client';

import { useEffect, useRef, useState } from 'react';
import { V4Button, V4Icon } from '@boletera/ui';
import styles from './_v5/escaner.module.scss';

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
        // El motivo técnico (permiso negado, módulo sin cargar…) sale en inglés y largo: la puerta necesita la salida.
        void e;
        setError(
          'No se pudo abrir la cámara. Revisa el permiso del navegador o escribe el código.'
        );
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
    <div className={styles.camara}>
      {/* La ventana siempre se ve: con la cámara apagada es el recuadro de apuntado; encendida, el video. */}
      <div className={`${styles.visor} ${active ? styles.visorActivo : ''}`}>
        {active ? (
          <video ref={videoRef} playsInline muted aria-label="Vista de la cámara" />
        ) : (
          <V4Icon name="qr-code" size={56} className={styles.glifo} />
        )}
        <span className={styles.marcoVisor} aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </span>
        <span className={styles.barrido} aria-hidden="true" />
      </div>
      <V4Button
        variant="secondary"
        block
        onClick={() => setActive((current) => !current)}
        disabled={disabled}
      >
        <V4Icon name={active ? 'x' : 'qr-code'} size={16} />
        {active ? 'Detener cámara' : 'Escanear con cámara'}
      </V4Button>
      {error ? (
        <p className={styles.camaraError} role="alert">
          {error}
        </p>
      ) : disabled && !active ? (
        <p className={styles.camaraAviso}>Elige la función de esta puerta para abrir la cámara.</p>
      ) : null}
    </div>
  );
}
