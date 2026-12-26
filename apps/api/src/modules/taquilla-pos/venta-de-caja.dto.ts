import { IsBoolean, IsNumber, IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * `POST taquilla/ventas/:clientSaleId/devolver` (web, Android e iPhone). Lo que no esté aquí se rechaza. Que falte
 * `devolucionId` o `delCajon` lo contesta el servicio con su código.
 */
export class DevolverVentaDto {
  @IsString()
  terminalId!: string;

  /** Llave de esta devolución: la misma en cada reintento. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  devolucionId?: string;

  /** ¿Salió en efectivo del cajón? Sin tipo para que «"false"» no se convierta en verdadero. */
  @IsOptional()
  @IsBoolean()
  delCajon?: unknown;

  @IsOptional()
  @IsNumber()
  monto?: number;

  @IsOptional()
  @IsString()
  forma?: string;

  /** Cuánto se cobró en efectivo y cuánto con tarjeta: solo para una mixta cuyo reparto no se conoce. */
  @IsOptional()
  @IsNumber()
  cobroEfectivo?: number;

  @IsOptional()
  @IsNumber()
  cobroTarjeta?: number;

  @IsOptional()
  @IsString()
  sessionId?: string;

  @IsOptional()
  @IsString()
  moneda?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  referencia?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  sinReferenciaMotivo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  motivo?: string;

  @IsOptional()
  @IsString()
  managerPin?: string;

  /** La devolución se anotó sin conexión y sin PIN: lo que no quede exento de PIN se guarda «por registrar». */
  @IsOptional()
  @IsBoolean()
  anotadaSinRed?: unknown;

  /** El turno en que el cajero devolvió el dinero, si no es el de ahora. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  devueltaEnTurno?: string;
}

/** `POST taquilla/ventas/:clientSaleId/registrar`: el gerente registra lo que la caja anotó sin conexión. */
export class RegistrarDevolucionDto {
  @IsString()
  terminalId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  motivo?: string;

  @IsOptional()
  @IsString()
  managerPin?: string;
}
