import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma, type PaymentGatewayAccount } from '@prisma/client';
import {
  CentumPayProvider,
  SERVER_GATEWAY_ACCOUNT_ID,
  centumPayCredentialsFromEnv,
  centumPayServerTestMode,
  centumPayAccountAllowed,
  gatewayCatalogEntry,
  gatewayWebhookUrl,
  isCredentialVaultReady,
  maskCredential,
  normalizeGatewayCredentials,
  openCredentials,
  sealCredentials,
  type GatewayAccount,
} from '@boletera/payments';
import { PrismaService } from '../prisma/prisma.service';

const PROVIDER = 'centumpay';

export type GatewayView = {
  vaultReady: boolean;
  provider: ReturnType<typeof gatewayCatalogEntry>;
  account: {
    id: string;
    credentialHints: Record<string, string>;
    testMode: boolean;
    active: boolean;
    webhookUrl: string;
    lastVerifiedAt: Date | null;
    lastVerifyError: string | null;
  } | null;
  ready: boolean;
  reason: string | null;
};

/** Origen público de la tienda: el comprador paga ahí y CentumPay avisa ahí (`/api/v1`). */
export function publicOrigin(): string {
  return (
    process.env.PAYMENTS_PUBLIC_URL ||
    process.env.WEB_URL ||
    'http://localhost:3000'
  ).replace(/\/$/, '');
}

/**
 * Pasarela de pagos de cada organización (CentumPay).
 *
 * Las llaves se pegan en el panel y se guardan cifradas con
 * PAYMENT_CREDENTIALS_KEY; no vuelven a salir de la API. El panel solo ve los
 * últimos cuatro caracteres. Sin cuenta lista, la tienda sigue con Banorte.
 */
@Injectable()
export class PaymentGatewayService {
  private readonly logger = new Logger(PaymentGatewayService.name);
  private readonly centumpay = new CentumPayProvider();

  constructor(private readonly prisma: PrismaService) {}

  private status(row: PaymentGatewayAccount | null): { ready: boolean; reason: string | null } {
    if (!row) return { ready: false, reason: 'Sin pasarela propia: la tienda cobra con Banorte.' };
    if (!row.active) return { ready: false, reason: 'La pasarela está apagada.' };
    if (!row.credentialsEnc)
      return { ready: false, reason: 'La pasarela no tiene llaves guardadas.' };
    if (!isCredentialVaultReady()) {
      return { ready: false, reason: 'El servidor no tiene la llave maestra de pagos.' };
    }
    if (!centumPayAccountAllowed(row)) {
      return {
        ready: false,
        reason:
          'CentumPay está en homologación: por ahora solo cobra con la cuenta en modo pruebas.',
      };
    }
    return { ready: true, reason: null };
  }

  private toAccount(row: PaymentGatewayAccount): GatewayAccount {
    const origin = publicOrigin();
    return {
      id: row.id,
      provider: PROVIDER,
      credentials: openCredentials(row.credentialsEnc ?? '', row.id),
      webUrl: origin,
      apiUrl: origin,
      testMode: row.testMode,
    };
  }

  async view(organizationId: string): Promise<GatewayView> {
    const row = await this.prisma.paymentGatewayAccount.findUnique({ where: { organizationId } });
    return {
      vaultReady: isCredentialVaultReady(),
      provider: gatewayCatalogEntry(PROVIDER),
      account: row
        ? {
            id: row.id,
            credentialHints: (row.credentialHints as Record<string, string> | null) ?? {},
            testMode: row.testMode,
            active: row.active,
            webhookUrl: gatewayWebhookUrl({
              id: row.id,
              provider: PROVIDER,
              apiUrl: publicOrigin(),
            }),
            lastVerifiedAt: row.lastVerifiedAt,
            lastVerifyError: row.lastVerifyError,
          }
        : null,
      ...this.status(row),
    };
  }

  async save(
    organizationId: string,
    input: { credentials?: Record<string, unknown>; testMode?: boolean; active?: boolean },
    actor?: string
  ): Promise<GatewayView> {
    if (!isCredentialVaultReady()) {
      throw new ServiceUnavailableException(
        'El servidor no tiene la llave maestra para guardar llaves de pasarela (PAYMENT_CREDENTIALS_KEY).'
      );
    }
    const existing = await this.prisma.paymentGatewayAccount.findUnique({
      where: { organizationId },
    });
    const id = existing?.id ?? `pga_${randomUUID().replace(/-/g, '')}`;
    const previous = existing?.credentialsEnc
      ? openCredentials(existing.credentialsEnc, existing.id)
      : {};
    const { credentials, missing } = normalizeGatewayCredentials(
      PROVIDER,
      input.credentials ?? {},
      previous
    );
    if (missing.length > 0) throw new BadRequestException(`Faltan llaves: ${missing.join(', ')}`);

    const data = {
      provider: PROVIDER,
      credentialsEnc: sealCredentials(credentials, id),
      credentialHints: Object.fromEntries(
        Object.entries(credentials).map(([k, v]) => [k, maskCredential(v)])
      ) as Prisma.InputJsonValue,
      testMode: Boolean(input.testMode),
      active: input.active ?? true,
      updatedBy: actor ?? null,
    };
    let row = existing
      ? await this.prisma.paymentGatewayAccount.update({ where: { id }, data })
      : await this.prisma.paymentGatewayAccount.create({ data: { id, organizationId, ...data } });

    // La bitácora dice quién cambió la pasarela, nunca las llaves.
    await this.prisma.auditEvent.create({
      data: {
        action: 'payment_gateway.saved',
        entityType: 'PaymentGatewayAccount',
        entityId: row.id,
        organizationId,
        userId: actor ?? null,
        metadata: { provider: PROVIDER, testMode: row.testMode, keys: Object.keys(credentials) },
      },
    });

    // Comprobación de llaves sin cobro. NO se registra la dirección de avisos:
    // CentumPay guarda una sola por comercio y la tiene ExperienceBT, que comparte
    // la cuenta. Black Ticket confirma sus ventas consultando `token_status`
    // (conciliación periódica del worker).
    let error: string | null = null;
    try {
      await this.centumpay.verifyKeys(this.toAccount(row));
    } catch (e) {
      error = (e instanceof Error ? e.message : String(e)).slice(0, 300);
      this.logger.warn(`CentumPay set_sale_webhook (${row.id}): ${error}`);
    }
    row = await this.prisma.paymentGatewayAccount.update({
      where: { id: row.id },
      data: { lastVerifiedAt: error ? null : new Date(), lastVerifyError: error },
    });
    return this.view(organizationId);
  }

  async remove(organizationId: string): Promise<GatewayView> {
    await this.prisma.paymentGatewayAccount.deleteMany({ where: { organizationId } });
    return this.view(organizationId);
  }

  /** Cuenta con la que cobra la venta en línea de esta organización, o `null` (Banorte). */
  /** Cuenta CentumPay del servidor (/opt/secrets/centumpay.env → CENTUMPAY_*). */
  private serverAccount(): GatewayAccount | null {
    const credentials = centumPayCredentialsFromEnv();
    if (!credentials) return null;
    const origin = publicOrigin();
    return {
      id: SERVER_GATEWAY_ACCOUNT_ID,
      provider: PROVIDER,
      credentials,
      webUrl: origin,
      apiUrl: origin,
      testMode: centumPayServerTestMode(),
    };
  }

  async accountForSale(organizationId: string): Promise<GatewayAccount | null> {
    // La cuenta del servidor es la de toda la plataforma.
    const server = this.serverAccount();
    if (server) return centumPayAccountAllowed(server) ? server : null;
    // Decisión de Adam (18-12-2026): una sola cuenta CentumPay para todo. Si la
    // organización no tiene una propia, cobra con la primera que se guardó.
    const row =
      (await this.prisma.paymentGatewayAccount.findUnique({ where: { organizationId } })) ??
      (await this.prisma.paymentGatewayAccount.findFirst({
        where: { active: true, provider: PROVIDER },
        orderBy: { createdAt: 'asc' },
      }));
    return this.status(row).ready && row ? this.toAccount(row) : null;
  }

  /** Cuenta por id (aviso de pago o conciliación). */
  async accountForWebhook(
    id: string
  ): Promise<{ account: GatewayAccount; organizationId: string | null } | null> {
    if (id === SERVER_GATEWAY_ACCOUNT_ID) {
      const server = this.serverAccount();
      return server ? { account: server, organizationId: null } : null;
    }
    const row = await this.prisma.paymentGatewayAccount.findUnique({ where: { id } });
    if (!row || !row.credentialsEnc || !isCredentialVaultReady()) return null;
    return { account: this.toAccount(row), organizationId: row.organizationId };
  }

  get provider(): CentumPayProvider {
    return this.centumpay;
  }
}
