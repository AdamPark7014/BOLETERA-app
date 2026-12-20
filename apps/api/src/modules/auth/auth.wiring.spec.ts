import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { AuditService } from '../../common/audit.service';
import { NotificationService } from '../notification/notification.service';
import { PrismaService } from '../prisma/prisma.service';
import { AccountDeletionService } from './account-deletion.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { EmailCodeLoginService } from './email-code-login.service';
import { SessionRefreshService } from './session-refresh.service';
import { AccountProfileService } from './account-profile.service';
import { RedisService } from '../../common/redis.service';
import { MailService } from '../notification/mail.service';
import { InvitationsService } from './invitations.service';
import { PermissionsService } from './permissions.service';
import { SocialAuthService } from './social-auth.service';
import { SocialProofService } from './social-proof.service';
import { SocialTokenVerifier } from './social-token.verifier';

/**
 * tsc no ve la inyección de dependencias de Nest: un servicio importado como tipo
 * o una dependencia que falta solo explotan al arrancar. Esto lo prueba en seco.
 */
describe('AuthModule · cableado de Google, Apple y eliminar cuenta', () => {
  it('Nest resuelve el controlador con sus servicios nuevos', async () => {
    const mod = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        AuthService,
        InvitationsService,
        SocialTokenVerifier,
        SocialProofService,
        SocialAuthService,
        AccountDeletionService,
        EmailCodeLoginService,
        SessionRefreshService,
        AccountProfileService,
        { provide: RedisService, useValue: {} },
        { provide: MailService, useValue: {} },
        { provide: PrismaService, useValue: {} },
        { provide: JwtService, useValue: {} },
        { provide: NotificationService, useValue: {} },
        { provide: PermissionsService, useValue: {} },
        { provide: AuditService, useValue: {} },
      ],
    }).compile();

    const controller = mod.get(AuthController);
    expect(controller).toBeInstanceOf(AuthController);
    expect(mod.get(SocialAuthService)).toBeInstanceOf(SocialAuthService);
    expect(mod.get(AccountDeletionService)).toBeInstanceOf(AccountDeletionService);
    expect(mod.get(EmailCodeLoginService)).toBeInstanceOf(EmailCodeLoginService);
    expect(mod.get(SocialProofService)).toBeInstanceOf(SocialProofService);
    // Una sola instancia del verificador (comparte la caché de llaves de Google y Apple).
    expect(mod.get(SocialTokenVerifier)).toBe(mod.get(SocialTokenVerifier));
  });
});
