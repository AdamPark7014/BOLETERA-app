import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ticketTypeLabel } from '../../common/buyer-types';
import { SAMPLE_LABEL, isSample } from '../../common/sample-event';
import { eventTimeZone } from '@boletera/shared';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { PrismaService } from '../prisma/prisma.service';
import { formatEventDateTime, formatMoney } from './email-layout';
import { EventContext, policyLine, seatLabel } from './email-templates';

/**
 * ============================================================================
 * POR QUÉ ESTE PDF NO LLEVA EL QR DE ACCESO (léeme antes de "arreglarlo")
 * ============================================================================
 *
 * Este archivo generaba un QR firmado por boleto con `buildQrPayload()`. Ese QR
 * es *rotativo*: `@boletera/crypto` firma la ventana temporal actual, la ventana
 * dura 15 s y el escáner acepta como mucho la anterior. Validez efectiva: ~30 s.
 *
 * Un PDF se genera una vez y se enseña en la puerta días después. El QR impreso
 * caducaba a los 30 segundos de crearse: nacía muerto. El asistente llegaba con
 * su boleto "oficial" y el escáner respondía "Invalid or expired QR". No era un
 * detalle estético, era una entrega rota.
 *
 * Se descartó bajar la rotación o firmar una ventana larga solo para el PDF:
 * eso convierte el papel en una credencial copiable (una foto del QR vale para
 * entrar) y es justo el ataque que la rotación existe para impedir.
 *
 * La solución es separar los dos medios:
 *
 *   - ACCESO AUTOMÁTICO → vista web (`GET /orders/:publicId/qrcodes`), que firma
 *     en el momento y refresca sola. Ahí sigue estando `requireTicketQrSecret()`
 *     como única fuente de la clave, junto al escáner que la verifica.
 *   - RESPALDO IMPRESO → este PDF: lleva el `Ticket.code` (BLT-…) en texto
 *     grande y en un QR estático sin firma. Ese código NO abre el torniquete;
 *     se valida en taquilla, donde `POST /access/scan` lo acepta como
 *     `ticketCode` (entrada manual, sin firma). Ese camino funciona de verdad.
 *
 * Por eso este servicio ya no importa `buildQrPayload` ni la clave de firma: no
 * firma nada. El documento lo dice en su propio cuerpo para que el portador no
 * llegue a la puerta creyendo que el papel abre el acceso.
 */

export type TicketPdfRow = {
  id: string;
  code: string;
  section?: string | null;
  row?: string | null;
  seatNumber?: string | null;
  /** Nombre de la oferta ("VIP", "General"). Se rellena solo si se conoce. */
  offerName?: string | null;
};

export type TicketPdfOptions = {
  eventTitle: string;
  publicId: string;
  buyerName: string;
  /**
   * Ya no se usa para firmar (ver cabecera). Se conserva porque las llamadas
   * existentes lo pasan y porque identifica el evento en los logs.
   */
  eventId?: string;
  tickets: TicketPdfRow[];
  /** Contexto del evento. Si falta, se completa desde la base con `publicId`. */
  event?: Partial<EventContext>;
  totalAmount?: unknown;
  currency?: string;
  /** Evento de muestra: cada página lleva la leyenda «Muestra, no válido» cruzada. */
  sample?: boolean;
};

/** Medidas del documento. A4 en puntos (72 pt = 1 pulgada). */
const MARGIN = 42;
/** Tarjeta del boleto: dónde empieza, cuánto mide y el ancho del talón. */
const CARD_TOP = MARGIN + 58;
const CARD_H = 300;
const STUB_W = 158;

/** Colores de la marca Black Ticket (mismos valores que `@boletera/ui`). */
const PDF = {
  night: '#141312',
  gold: '#A68A6B',
  goldDeep: '#8B7053',
  goldSoft: '#D9C2A3',
  paper: '#f6f3ee',
  faint: '#7a736b',
} as const;

@Injectable()
export class TicketPdfService {
  private readonly logger = new Logger(TicketPdfService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService
  ) {}

  async buildPdfBuffer(opts: TicketPdfOptions): Promise<Buffer> {
    const context = await this.resolveContext(opts);

    const doc = new PDFDocument({
      size: 'A4',
      margin: MARGIN,
      info: {
        Title: `Boletos ${opts.publicId} · ${context.event.title}`,
        Author: 'Black Ticket',
        Subject: `Boletos de la orden ${opts.publicId}`,
      },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));

    const done = new Promise<Buffer>((resolve, reject) => {
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
    });

    const tickets = opts.tickets ?? [];
    if (!tickets.length) {
      // Un PDF vacío desconcierta más que un mensaje explícito.
      doc.fontSize(14).text('Esta orden no tiene boletos emitidos.', { align: 'center' });
      doc.end();
      return done;
    }

    for (let i = 0; i < tickets.length; i++) {
      // Un boleto por página: se recorta, se reparte y se escanea de uno en uno.
      if (i > 0) doc.addPage();
      await this.drawTicketPage(doc, tickets[i], i, tickets.length, context, opts);
      if (context.sample) this.drawSampleMark(doc);
    }

    doc.end();
    return done;
  }

  /**
   * Completa los datos del evento desde la base cuando quien llama no los trae.
   *
   * `orders.service.buildTicketsPdf` (la descarga desde la web) solo pasa
   * título, orden y butacas. En lugar de obligar a cambiar ese llamador —y de
   * dejar dos calidades de PDF según por dónde se pida— el servicio se completa
   * solo. Si la consulta falla, se emite el PDF con lo que haya: un boleto sin
   * dirección del recinto sigue sirviendo; no emitirlo, no.
   */
  private async resolveContext(opts: TicketPdfOptions): Promise<{
    event: EventContext;
    totalAmount: unknown;
    currency: string;
    offerByTicketCode: Map<string, string>;
    sample: boolean;
  }> {
    const provided = opts.event ?? {};
    let sample = opts.sample === true;
    const offerByTicketCode = new Map<string, string>();
    const needsLookup = !provided.venueName || !provided.startsAt;

    let event: EventContext = {
      title: opts.eventTitle,
      startsAt: provided.startsAt ?? null,
      endsAt: provided.endsAt ?? null,
      timezone: provided.timezone ?? null,
      venueName: provided.venueName ?? null,
      venueAddress: provided.venueAddress ?? null,
      venueCity: provided.venueCity ?? null,
      venueState: provided.venueState ?? null,
      transferAllowed: provided.transferAllowed,
      refundable: provided.refundable,
    };
    let totalAmount = opts.totalAmount;
    let currency = opts.currency ?? 'MXN';

    if (!needsLookup) return { event, totalAmount, currency, offerByTicketCode, sample };

    try {
      const order = await this.prisma.order.findUnique({
        where: { publicId: opts.publicId },
        include: {
          event: { include: { venue: true } },
          items: { include: { offer: true, tickets: true } },
        },
      });
      if (order) {
        sample = sample || isSample(order.event);
        event = {
          title: order.event?.title ?? opts.eventTitle,
          startsAt: order.event?.startsAt ?? null,
          endsAt: order.event?.endsAt ?? null,
          timezone: eventTimeZone(order.event),
          venueName: order.event?.venue?.name ?? null,
          venueAddress: order.event?.venue?.address ?? null,
          venueCity: order.event?.venue?.city ?? null,
          venueState: order.event?.venue?.state ?? null,
          transferAllowed: order.event?.transferAllowed && !order.event?.nonTransferable,
          refundable: order.event?.refundable,
        };
        totalAmount = totalAmount ?? order.totalAmount;
        currency = opts.currency ?? String(order.currency ?? 'MXN');
        for (const item of order.items ?? []) {
          for (const ticket of item.tickets ?? []) {
            const label = ticketTypeLabel(item.offer?.name, item.buyerTypeName);
            if (label) offerByTicketCode.set(ticket.code, label);
          }
        }
      }
    } catch (error) {
      this.logger.warn(
        `No se pudo completar el contexto del PDF de ${opts.publicId}: ${error instanceof Error ? error.message : String(error)}`
      );
    }

    return { event, totalAmount, currency, offerByTicketCode, sample };
  }

  /**
   * Sello del boleto de muestra, sin tapar ningún dato: un recuadro en el hueco del talón (viaja con la tarjeta si se
   * recorta) y la leyenda cruzada en la parte blanca de la hoja. Se lee igual impreso en blanco y negro.
   */
  private drawSampleMark(doc: PDFKit.PDFDocument) {
    const [primera, segunda] = SAMPLE_LABEL.toUpperCase().split(', ');
    const stubLeft = doc.page.width - MARGIN - STUB_W;
    const box = { x: stubLeft + 14, y: CARD_TOP + CARD_H - 86, w: STUB_W - 28, h: 48 };
    doc.save();
    doc.rect(box.x, box.y, box.w, box.h).lineWidth(2).fillAndStroke('#ffffff', '#b3141b');
    doc
      .font('Helvetica-Bold')
      .fontSize(17)
      .fillColor('#b3141b')
      .text(primera, box.x, box.y + 8, { width: box.w, align: 'center', lineBreak: false })
      .text(segunda, box.x, box.y + 27, { width: box.w, align: 'center', lineBreak: false });
    doc.restore();

    const text = SAMPLE_LABEL.toUpperCase();
    const x = doc.page.width / 2;
    const y = CARD_TOP + CARD_H + 270;
    doc.save();
    doc.rotate(-16, { origin: [x, y] });
    doc.font('Helvetica-Bold').fontSize(40).fillColor('#b3141b');
    doc.text(text, x - doc.widthOfString(text) / 2, y - 16, { lineBreak: false });
    doc.restore();
  }

  /**
   * Una página = un boleto, con la marca Black Ticket.
   *
   * El boleto es una tarjeta: cuerpo negro con evento y butaca, línea de corte
   * con muescas y talón dorado con el QR del código. La hoja es blanca (no se
   * gasta tinta de más al imprimir) y todo dato va en texto con su etiqueta: en
   * blanco y negro el negro sigue negro y el dorado sale gris, sin perder nada.
   */
  private async drawTicketPage(
    doc: PDFKit.PDFDocument,
    ticket: TicketPdfRow,
    index: number,
    total: number,
    context: {
      event: EventContext;
      totalAmount: unknown;
      currency: string;
      offerByTicketCode: Map<string, string>;
    },
    opts: TicketPdfOptions
  ) {
    const left = MARGIN;
    const width = doc.page.width - MARGIN * 2;
    const right = left + width;
    const event = context.event;
    const offerName = ticket.offerName ?? context.offerByTicketCode.get(ticket.code) ?? null;

    // --- Cabecera: logo y número de boleto
    this.drawLogo(doc, left, MARGIN - 4);
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor(PDF.faint)
      .text(`Boleto ${index + 1} de ${total}`, left, MARGIN + 2, { width, align: 'right' })
      .text(`Orden ${opts.publicId}`, left, doc.y + 1, { width, align: 'right' });

    // --- Tarjeta del boleto
    const top = CARD_TOP;
    const cardH = CARD_H;
    const stubW = STUB_W;
    const bodyW = width - stubW;
    const cutX = left + bodyW;

    doc.save();
    doc.roundedRect(left, top, width, cardH, 14).clip();
    doc.rect(left, top, bodyW, cardH).fill(PDF.night);
    doc.rect(cutX, top, stubW, cardH).fill(PDF.gold);
    doc.restore();

    // Muescas y línea de corte
    doc.circle(cutX, top, 9).fill('#ffffff');
    doc.circle(cutX, top + cardH, 9).fill('#ffffff');
    doc
      .moveTo(cutX, top + 14)
      .lineTo(cutX, top + cardH - 14)
      .lineWidth(1.2)
      .dash(4, { space: 3 })
      .strokeColor('#ffffff')
      .stroke()
      .undash();

    // Cuerpo: evento
    const pad = 22;
    const innerW = bodyW - pad * 2;
    let y = top + pad;
    doc
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .fillColor(PDF.goldSoft)
      .text('BLACK TICKET PRESENTA', left + pad, y, { width: innerW, characterSpacing: 2.2 });
    y = doc.y + 6;
    doc
      .font('Helvetica-Bold')
      .fontSize(21)
      .fillColor('#ffffff')
      .text(event.title, left + pad, y, { width: innerW, height: 54, ellipsis: true, lineGap: 1 });
    y = Math.min(doc.y, y + 54) + 8;
    doc
      .font('Helvetica-Bold')
      .fontSize(11)
      .fillColor(PDF.goldSoft)
      .text(formatEventDateTime(event.startsAt, event.timezone), left + pad, y, { width: innerW });
    y = doc.y + 3;
    const venueName = event.venueName ?? 'Recinto por confirmar';
    const venueAddress = [event.venueAddress, event.venueCity, event.venueState]
      .filter(Boolean)
      .join(', ');
    doc
      .font('Helvetica')
      .fontSize(10)
      .fillColor('#e7dccd')
      .text(venueName, left + pad, y, {
        width: innerW,
      });
    if (venueAddress) {
      doc
        .fontSize(8.5)
        .fillColor('#a79c90')
        .text(venueAddress, left + pad, doc.y + 1, { width: innerW, height: 22, ellipsis: true });
    }

    // Cuerpo: butaca en grande
    const gridY = top + cardH - 118;
    doc
      .moveTo(left + pad, gridY)
      .lineTo(cutX - pad, gridY)
      .lineWidth(0.6)
      .strokeColor('#3a352f')
      .stroke();
    const general = !ticket.section && !ticket.row && !ticket.seatNumber;
    const cells = general
      ? [{ k: 'ACCESO', v: 'General', w: 1 }]
      : [
          { k: 'SECCIÓN', v: ticket.section || '—', w: 0.46 },
          { k: 'FILA', v: ticket.row || '—', w: 0.22 },
          { k: 'ASIENTO', v: ticket.seatNumber || '—', w: 0.32 },
        ];
    let cx = left + pad;
    for (const cell of cells) {
      const cw = innerW * cell.w;
      doc
        .font('Helvetica-Bold')
        .fontSize(7)
        .fillColor('#8f857a')
        .text(cell.k, cx, gridY + 12, { width: cw - 6, characterSpacing: 1.6 });
      doc
        .font('Helvetica-Bold')
        .fontSize(20)
        .fillColor('#ffffff')
        .text(cell.v, cx, gridY + 24, { width: cw - 6, height: 26, ellipsis: true });
      cx += cw;
    }
    const footY = gridY + 62;
    doc
      .moveTo(left + pad, footY)
      .lineTo(cutX - pad, footY)
      .lineWidth(0.6)
      .strokeColor('#3a352f')
      .stroke();
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor('#a79c90')
      .text('Titular ', left + pad, footY + 12, { continued: true })
      .font('Helvetica-Bold')
      .fillColor('#f3efe9')
      .text(opts.buyerName || 'Sin nombre');
    doc
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .fillColor(PDF.goldSoft)
      .text((offerName ?? 'Entrada general').toUpperCase(), left + pad, footY + 12, {
        width: innerW,
        align: 'right',
        characterSpacing: 1,
      });

    // Talón: QR estático con el código, nada más. Sin firma y sin credencial de
    // la orden — este papel puede acabar impreso o reenviado.
    const qrBox = 118;
    const qrX = cutX + (stubW - qrBox) / 2;
    const qrY = top + 52;
    doc
      .font('Helvetica-Bold')
      .fontSize(7)
      .fillColor(PDF.night)
      .text('CÓDIGO DEL BOLETO', cutX, top + 28, {
        width: stubW,
        align: 'center',
        characterSpacing: 1.6,
      });
    doc.roundedRect(qrX, qrY, qrBox, qrBox, 10).fill('#ffffff');
    const qrDataUrl = await QRCode.toDataURL(ticket.code, {
      width: 320,
      margin: 0,
      errorCorrectionLevel: 'M',
      color: { dark: '#0b0b0c', light: '#FFFFFF' },
    });
    const qrBuffer = Buffer.from(qrDataUrl.replace(/^data:image\/png;base64,/, ''), 'base64');
    doc.image(qrBuffer, qrX + 9, qrY + 9, { width: qrBox - 18, height: qrBox - 18 });
    doc
      .font('Courier-Bold')
      .fontSize(11)
      .fillColor(PDF.night)
      .text(ticket.code, cutX + 6, qrY + qrBox + 12, { width: stubW - 12, align: 'center' });
    doc
      .font('Helvetica')
      .fontSize(7.5)
      .fillColor('#2a241e')
      .text('Validación en taquilla', cutX, doc.y + 4, { width: stubW, align: 'center' });
    this.drawStar(doc, cutX + stubW / 2, top + cardH - 26, 5, '#2a241e');

    // --- Cómo entrar: tres pasos. Es la parte que evita discusiones en la puerta.
    const webUrl = String(
      this.config.get('WEB_URL') ?? process.env.WEB_URL ?? 'http://localhost:3000'
    ).replace(/\/$/, '');
    const steps = [
      {
        t: 'Entra con tu teléfono',
        d: `Abre tus boletos en ${webUrl.replace(/^https?:\/\//, '')} o en la app: el QR de acceso se renueva solo y es el que lee la puerta.`,
      },
      {
        t: 'Este PDF es tu respaldo',
        d: 'El código de arriba se valida en taquilla, no en la puerta automática.',
      },
      {
        t: 'Llega con tiempo',
        d: 'Trae identificación oficial con el nombre de la compra. Cada código vale por una sola entrada.',
      },
    ];
    const stepsY = top + cardH + 26;
    const gap = 12;
    const stepW = (width - gap * 2) / 3;
    const stepH = 118;
    steps.forEach((step, i) => {
      const sx = left + i * (stepW + gap);
      doc.roundedRect(sx, stepsY, stepW, stepH, 10).fill(PDF.paper);
      doc.circle(sx + 22, stepsY + 22, 10).fill(PDF.gold);
      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .fillColor(PDF.night)
        .text(String(i + 1), sx + 12, stepsY + 17, { width: 20, align: 'center' });
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor(PDF.night)
        .text(step.t, sx + 14, stepsY + 42, { width: stepW - 28 });
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor('#4f4a44')
        .text(step.d, sx + 14, doc.y + 3, { width: stepW - 28, lineGap: 1.2 });
    });

    // --- Condiciones y pie
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor(PDF.faint)
      .text(`Condiciones: ${policyLine(event)}`, left, stepsY + stepH + 18, { width });

    const footerY = doc.page.height - MARGIN - 26;
    doc.moveTo(left, footerY).lineTo(right, footerY).lineWidth(0.5).strokeColor('#d8d2c8').stroke();
    const paid =
      context.totalAmount !== undefined && context.totalAmount !== null
        ? ` · Total de la orden ${formatMoney(context.totalAmount, context.currency)}`
        : '';
    doc
      .font('Helvetica')
      .fontSize(7.5)
      .fillColor(PDF.faint)
      .text(
        `Orden ${opts.publicId} · ${opts.buyerName}${paid} · Generado el ${formatEventDateTime(new Date(), event.timezone)}. ` +
          'La reproducción de este boleto no otorga accesos adicionales: cada código admite una sola entrada.',
        left,
        footerY + 6,
        { width }
      );
  }

  /** Logo de texto: «Black» en cursiva sobre «TICKET» espaciado entre estrellas. */
  private drawLogo(doc: PDFKit.PDFDocument, x: number, y: number) {
    doc.font('Times-BoldItalic').fontSize(30).fillColor(PDF.night).text('Black', x, y, {
      lineBreak: false,
    });
    const wordY = y + 32;
    doc
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .fillColor(PDF.goldDeep)
      .text('TICKET', x + 13, wordY, { characterSpacing: 3, lineBreak: false });
    this.drawStar(doc, x + 6, wordY + 3.5, 3, PDF.goldDeep);
    this.drawStar(doc, x + 62, wordY + 3.5, 3, PDF.goldDeep);
  }

  /** Estrella de cinco puntas (Helvetica estándar no trae el carácter ★). */
  private drawStar(doc: PDFKit.PDFDocument, cx: number, cy: number, r: number, color: string) {
    const points: [number, number][] = [];
    for (let i = 0; i < 10; i++) {
      const radius = i % 2 === 0 ? r : r * 0.45;
      const angle = -Math.PI / 2 + (i * Math.PI) / 5;
      points.push([cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]);
    }
    doc.polygon(...points).fill(color);
  }
}
