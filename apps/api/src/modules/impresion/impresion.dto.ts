import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { CLAVES_DE_PERFIL } from './perfiles';

/** Tope de boletos por impresión: más papel que eso se pide por partes. */
export const MAX_BOLETOS = 100;

export class EditarImpresoraDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  nombre?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  ubicacion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  host?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(65535)
  puerto?: number;

  @IsOptional()
  @IsIn(CLAVES_DE_PERFIL)
  perfil?: string;

  /** Se revisa entero en el servicio (`ajusteInvalido`), que dice cuál está mal. */
  @IsOptional()
  @IsObject()
  ajustes?: Record<string, unknown>;

  // Sin tipo para que «"false"» no se convierta en verdadero.
  @IsOptional()
  @IsBoolean()
  activa?: unknown;

  @IsOptional()
  @IsBoolean()
  predeterminada?: unknown;
}

export class CrearImpresoraDto extends EditarImpresoraDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  declare nombre: string;

  @IsString()
  @MaxLength(120)
  declare host: string;

  @IsIn(CLAVES_DE_PERFIL)
  declare perfil: string;
}

export class ImprimirDto {
  /** La misma en cada reintento de este papel; una nueva es una reimpresión. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  llave!: string;

  @IsIn(['BOLETOS', 'RECIBO', 'PRUEBA'])
  tipo!: 'BOLETOS' | 'RECIBO' | 'PRUEBA';

  /** Sin ella, la predeterminada de la organización. */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  impresoraId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  orderId?: string;

  /** Códigos (`BLT-…`) de los boletos que se quieren; sin ellos, todos los de la orden. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_BOLETOS)
  @IsString({ each: true })
  codigos?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(200)
  motivo?: string;
}

export class ResultadoDto {
  /** FALLO: no salió ni un byte. INCIERTA: se cortó a medias. */
  @IsIn(['IMPRESA', 'FALLO', 'INCIERTA'])
  estado!: 'IMPRESA' | 'FALLO' | 'INCIERTA';

  /** El `intento` que llegó con los bytes. */
  @IsOptional()
  @IsInt()
  @Min(1)
  intento?: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  detalle?: string;
}
