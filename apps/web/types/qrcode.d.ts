// El paquete `qrcode` ya está en las dependencias del web pero no trae tipos; solo se declara lo que se usa.
declare module 'qrcode' {
  export function toDataURL(
    text: string,
    options?: {
      margin?: number;
      width?: number;
      errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
      color?: { dark?: string; light?: string };
    }
  ): Promise<string>;
}
