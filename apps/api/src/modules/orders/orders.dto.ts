import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/**
 * Métodos que el cuerpo público puede *pedir*. No es una autorización: el
 * servicio vuelve a validarlos contra el canal efectivo (F1-01), porque
 * CASH/COMP solo existen en taquilla y antes bastaba mandarlos por POST.
 */
export const REQUESTABLE_PAYMENT_METHODS = ['CARD', 'SPEI', 'OXXO', 'CASH', 'COMP'] as const;

export class OrderLineDto {
  @IsString()
  @IsNotEmpty()
  offerId!: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  holdIds!: string[];
}

/** Cuántos boletos de una zona van con un tipo de comprador (Niño, INAPAM…). */
export class BuyerTypeLineDto {
  @IsString()
  @IsNotEmpty()
  buyerTypeId!: string;

  @IsString()
  @IsNotEmpty()
  offerId!: string;

  @IsInt()
  @Min(0)
  @Max(50)
  quantity!: number;
}

/**
 * Cuerpo aceptado por `POST /orders`. Con el ValidationPipe global
 * (`whitelist` + `forbidNonWhitelisted`) todo lo que no esté aquí se rechaza:
 * en particular `userId`, que ahora solo puede venir del JWT, y `isComp`, que
 * exige personal autenticado y se decide en el servicio.
 */
export class CreateOrderDto {
  @IsString()
  @IsNotEmpty()
  eventId!: string;

  @IsOptional()
  @IsString()
  offerId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  holdIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => OrderLineDto)
  items?: OrderLineDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => BuyerTypeLineDto)
  buyerTypes?: BuyerTypeLineDto[];

  @IsString()
  @MaxLength(120)
  buyerName!: string;

  @IsEmail()
  @MaxLength(255)
  buyerEmail!: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  buyerPhone?: string;

  @IsOptional()
  @IsIn(REQUESTABLE_PAYMENT_METHODS as unknown as string[])
  paymentMethod?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  installments?: number;

  /** Total que el comprador aprobó en pantalla; si el real es mayor, la orden responde 409 `ORDER_TOTAL_CHANGED`. */
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  expectedTotal?: number;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  promotionCode?: string;

  /** Código de afiliado/promotor desde `?ref=` en el enlace de venta. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  affiliateRef?: string;

  /** Motivo de la cortesía; solo se usa si el actor está autorizado a emitirla. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  compReason?: string;
}

/**
 * Quién pide leer una orden. `userId`/`email` salen del JWT verificado y
 * `accessToken` del enlace enviado por correo al comprador invitado.
 */
export type OrderRequester = {
  userId?: string;
  email?: string;
  accessToken?: string;
  /** Pase del teléfono confirmado (`x-bt-device`); ver `order-device.ts`. */
  deviceToken?: string;
};

/**
 * Cuenta para un reembolso que no vuelve a tarjeta. Aquí solo se acota la
 * forma; el dígito verificador de Banxico se comprueba en el servicio
 * (`clabe.ts`), que es quien responde el mensaje en español.
 */
export class RefundPayoutClabeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(24)
  clabe!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  accountHolder!: string;
}
