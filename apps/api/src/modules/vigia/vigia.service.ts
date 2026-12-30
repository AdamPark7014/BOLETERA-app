import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../../common/redis.service';
import { MailService } from '../notification/mail.service';
import { registroDeFallasDeCliente } from './fallas-de-cliente';
import { registroDeErrores, RegistroDeErrores } from './registro-de-errores';
import {
  avisoDeConciliacion,
  avisoDeErrores,
  avisoDeFallasDePantalla,
  UMBRAL_DE_ERRORES,
  UMBRAL_DE_FALLAS_DE_PANTALLA,
  VENTANA_DE_ERRORES_MS,
  type Aviso,
  type ChequeoResumido,
} from './reglas-de-aviso';

export type ResultadoDeVigia = { avisos: number; repetidos: number; enviados: number };

function escapar(texto: string): string {
  return texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Vigía de operación: mira lo que el sistema ya detecta (conciliación, errores del servidor) y avisa.
 *
 * Apagado por omisión. Sin `OPS_ALERTS_ENABLED=true` y `OPS_ALERT_EMAIL`, el aviso solo queda escrito en
 * el registro del servidor: no sale ningún correo. Encenderlo lo decide Adam.
 * Nunca lanza: un fallo del vigía no puede tumbar el chequeo que lo llamó.
 */
@Injectable()
export class VigiaService {
  private readonly logger = new Logger('Vigia');
  /** Respaldo del silencio cuando Redis no responde. */
  private readonly callados = new Map<string, number>();
  private registro: RegistroDeErrores = registroDeErrores;
  private pantallas: RegistroDeErrores = registroDeFallasDeCliente;

  constructor(
    private readonly redis: RedisService,
    private readonly mail: MailService
  ) {}

  /** Solo para pruebas: un registro propio en lugar del compartido. */
  usarRegistro(registro: RegistroDeErrores, pantallas?: RegistroDeErrores): void {
    this.registro = registro;
    this.pantallas = pantallas ?? new RegistroDeErrores();
  }

  async revisar(checks: ChequeoResumido[], ahora: number = Date.now()): Promise<ResultadoDeVigia> {
    const resultado: ResultadoDeVigia = { avisos: 0, repetidos: 0, enviados: 0 };
    try {
      const umbral = Number(process.env.OPS_ERROR_THRESHOLD) || UMBRAL_DE_ERRORES;
      const avisos = [
        avisoDeConciliacion(checks),
        avisoDeErrores(
          this.registro.recientes(VENTANA_DE_ERRORES_MS, ahora),
          this.registro.lista(5),
          umbral
        ),
        avisoDeFallasDePantalla(
          this.pantallas.recientes(VENTANA_DE_ERRORES_MS, ahora),
          this.pantallas.lista(5),
          Number(process.env.OPS_CLIENT_ERROR_THRESHOLD) || UMBRAL_DE_FALLAS_DE_PANTALLA
        ),
      ].filter((a): a is Aviso => a !== null);

      for (const aviso of avisos) {
        resultado.avisos += 1;
        if (!(await this.tocaAvisar(aviso, ahora))) {
          resultado.repetidos += 1;
          continue;
        }
        if (await this.entregar(aviso)) resultado.enviados += 1;
      }
    } catch (error) {
      this.logger.error(
        `El vigía falló: ${error instanceof Error ? error.message : String(error)}`
      );
    }
    return resultado;
  }

  /** `true` la primera vez; el mismo aviso calla hasta que pase su silencio. */
  private async tocaAvisar(aviso: Aviso, ahora: number): Promise<boolean> {
    const outcome = await this.redis.acquireLock(
      `vigia:aviso:${aviso.clave}`,
      '1',
      aviso.silencioSegundos
    );
    if (outcome === 'ACQUIRED') return true;
    if (outcome === 'TAKEN') return false;

    const hasta = this.callados.get(aviso.clave) ?? 0;
    if (hasta > ahora) return false;
    this.callados.set(aviso.clave, ahora + aviso.silencioSegundos * 1000);
    return true;
  }

  /** Devuelve `true` solo si salió un correo. */
  private async entregar(aviso: Aviso): Promise<boolean> {
    const para = (process.env.OPS_ALERT_EMAIL ?? '').trim();
    const encendido = process.env.OPS_ALERTS_ENABLED === 'true' && para !== '';

    this.logger.warn(
      `AVISO DE OPERACIÓN${encendido ? '' : ' (correo apagado)'}: ${aviso.titulo} | ${aviso.lineas.join(' | ')}`
    );
    if (!encendido) return false;
    if (!this.mail.isConfigured()) {
      this.logger.warn('El aviso no salió por correo: no hay transporte de correo configurado.');
      return false;
    }

    try {
      await this.mail.send({
        to: para,
        subject: aviso.titulo,
        html: `<p><strong>${escapar(aviso.titulo)}</strong></p><ul>${aviso.lineas
          .map((l) => `<li>${escapar(l)}</li>`)
          .join('')}</ul>`,
        text: `${aviso.titulo}\n\n${aviso.lineas.map((l) => `- ${l}`).join('\n')}`,
      });
      return true;
    } catch (error) {
      this.logger.error(
        `No se pudo mandar el aviso: ${error instanceof Error ? error.message : String(error)}`
      );
      return false;
    }
  }
}
