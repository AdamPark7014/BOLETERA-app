'use client';

import { useEffect, useRef, useState } from 'react';
import { TicketButton } from '@boletera/ui';
import styles from './scanner.module.scss';

type Props = {
  onScan: (text: string) => void;
  disabled?: boolean;
};

export function CameraScanner({ onScan, disabled }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [active, setActive] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!active || disabled) return;
    let stream: MediaStream | null = null;
    let raf = 0;
    let pause = 0;
    let last = { code: '', at: 0 };

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const Detector = (
          window as unknown as {
            BarcodeDetector?: new () => {
              detect: (src: ImageBitmapSource) => Promise<{ rawValue: string }[]>;
            };
          }
        ).BarcodeDetector;
        if (Detector && videoRef.current) {
          const detector = new Detector();
          const tick = async () => {
            if (!videoRef.current || videoRef.current.readyState < 2) {
              raf = requestAnimationFrame(tick);
              return;
            }
            try {
              const codes = await detector.detect(videoRef.current);
              const value = codes[0]?.rawValue;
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
              /* ignore frame errors */
            }
            raf = requestAnimationFrame(tick);
          };
          raf = requestAnimationFrame(tick);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'No se pudo acceder a la cámara');
        setActive(false);
      }
    }

    void start();
    return () => {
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
      {error ? <p className={styles.cameraNote}>{error}</p> : null}
      {active ? <video ref={videoRef} className={styles.video} playsInline muted /> : null}
      {active && !(window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector ? (
        <p className={styles.hint}>Este navegador no lee códigos con la cámara. Pega el código.</p>
      ) : null}
    </div>
  );
}
