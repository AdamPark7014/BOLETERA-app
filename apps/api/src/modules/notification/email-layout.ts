/**
 * Maquetación de los correos transaccionales.
 *
 * Los clientes de correo reales (Outlook de escritorio con el motor de Word,
 * Gmail saneando el CSS, apps móviles) no entienden flexbox, grid, ni hojas de
 * estilo externas o `<style>` fiables. Por eso aquí no hay `<div>` de
 * maquetación: solo tablas anidadas con estilos en línea y un ancho fijo de
 * 600 px, que es lo que cabe sin recortes en el panel de lectura de Outlook.
 *
 * Cada correo se describe como un `EmailDocument` (bloques semánticos) y de esa
 * misma descripción se generan las DOS versiones, HTML y texto plano. Cuando se
 * escriben por separado, una de las dos acaba desactualizada; aquí no puede
 * pasar. La versión de texto no es decorativa: los filtros antispam penalizan
 * los correos que solo traen HTML y hay lectores (accesibilidad, relojes,
 * clientes corporativos) que solo muestran esa parte.
 */

/** Ancho canónico del cuerpo. Más de 600 px se recorta en Outlook. */
const BODY_WIDTH = 600;

/**
 * Marca Black Ticket: cabecera negra con el logo, cuerpo claro (los clientes de
 * correo en modo oscuro invierten mal los fondos negros largos) y dorado de
 * marca solo en el botón y los acentos. Mismos valores que `@boletera/ui`.
 */
const COLOR = {
  page: '#eeebe6',
  card: '#ffffff',
  border: '#e7e2da',
  ink: '#141312',
  muted: '#4f4a44',
  faint: '#7a736b',
  night: '#0b0b0c',
  nightInk: '#f3efe9',
  gold: '#A68A6B',
  goldSoft: '#D9C2A3',
  /** Dorado oscurecido para enlaces sobre blanco (contraste ≥ 4.5:1). */
  link: '#6f573d',
  accent: '#A68A6B',
  accentInk: '#0b0b0c',
} as const;

/** Nombre de la marca en el texto plano y en los títulos. */
export const BRAND_NAME = 'Black Ticket';

/** Paleta de los avisos destacados. El texto siempre es legible en blanco y negro. */
const TONE = {
  info: { bg: '#f7f2ea', border: '#e6d8c3', ink: '#5c4630' },
  success: { bg: '#ecfdf5', border: '#a7f3d0', ink: '#065f46' },
  warning: { bg: '#fffbeb', border: '#fde68a', ink: '#92400e' },
  danger: { bg: '#fef2f2', border: '#fecaca', ink: '#991b1b' },
} as const;

export type EmailTone = keyof typeof TONE;

/** Fila etiqueta/valor de una ficha de datos. */
export type EmailDetailRow = { label: string; value: string };

export type EmailBlock =
  | { kind: 'paragraph'; text: string; muted?: boolean }
  | { kind: 'details'; title?: string; rows: EmailDetailRow[] }
  | { kind: 'cta'; url: string; label: string; helper?: string }
  | { kind: 'list'; title?: string; items: string[]; ordered?: boolean }
  | { kind: 'callout'; tone: EmailTone; title?: string; text: string }
  | { kind: 'code'; label?: string; value: string; helper?: string }
  | { kind: 'divider' }
  /** Tarjeta del evento: título, fecha y recinto sobre negro con la fecha en dorado. */
  | {
      kind: 'event';
      title: string;
      when: string;
      venue?: string;
      /** Línea corta en dorado arriba del título («Tus boletos», «Recordatorio»). */
      eyebrow?: string;
    }
  /** Boletos de la orden, uno por renglón: «Platea VIP · Fila C · Asiento 14». */
  | { kind: 'tickets'; title?: string; items: { label: string; tag?: string }[] };

export type EmailDocument = {
  subject: string;
  /** Primera línea que enseña la bandeja junto al asunto. */
  preheader: string;
  heading: string;
  blocks: EmailBlock[];
  /** Pie con el aviso legal/transaccional propio de este correo. */
  footerNote?: string;
};

export type RenderedEmail = { subject: string; html: string; text: string };

/** Escapa todo lo que venga de la base de datos: nombres, títulos, notas. */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Escapa una URL para meterla en `href`.
 *
 * Se rechaza cualquier esquema que no sea http/https: una URL construida a
 * partir de configuración o de datos ajenos no debe poder convertirse en
 * `javascript:` dentro del correo.
 */
export function safeUrl(url: string): string {
  const trimmed = String(url ?? '').trim();
  if (!/^https?:\/\//i.test(trimmed)) return '#';
  return escapeHtml(trimmed);
}

/** Importe en formato mexicano. Los `Decimal` de Prisma entran como string. */
export function formatMoney(amount: unknown, currency = 'MXN'): string {
  const value = Number(amount ?? 0);
  const safeCurrency = /^[A-Z]{3}$/.test(String(currency)) ? String(currency) : 'MXN';
  try {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: safeCurrency,
      minimumFractionDigits: 2,
    }).format(Number.isFinite(value) ? value : 0);
  } catch {
    return `${safeCurrency} ${(Number.isFinite(value) ? value : 0).toFixed(2)}`;
  }
}

/**
 * Fecha y hora en la zona horaria del recinto, con el nombre de la zona.
 *
 * El asistente necesita la hora local del evento, no la del servidor ni la de
 * su teléfono: una función que llega tarde por una diferencia horaria es una
 * queja garantizada. Por eso la zona se imprime siempre.
 */
export function formatEventDateTime(
  date: Date | string | null | undefined,
  timezone?: string | null
): string {
  if (!date) return 'Por confirmar';
  const value = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(value.getTime())) return 'Por confirmar';
  const tz = timezone || 'America/Mexico_City';
  try {
    const formatted = new Intl.DateTimeFormat('es-MX', {
      timeZone: tz,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(value);
    // "sábado, 3 de mayo de 2025, 08:00 p.m. GMT-6" → mayúscula inicial.
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  } catch {
    // Zona horaria inválida en la BD: mejor una fecha en UTC que un 500.
    return `${value.toISOString().replace('T', ' ').slice(0, 16)} UTC`;
  }
}

/** Fecha corta (sin hora) para vencimientos y plazos administrativos. */
export function formatDate(
  date: Date | string | null | undefined,
  timezone?: string | null
): string {
  if (!date) return 'Sin fecha';
  const value = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(value.getTime())) return 'Sin fecha';
  try {
    return new Intl.DateTimeFormat('es-MX', {
      timeZone: timezone || 'America/Mexico_City',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(value);
  } catch {
    return value.toISOString().slice(0, 16).replace('T', ' ');
  }
}

// ==================== BLOQUES → HTML ====================

function renderParagraph(block: Extract<EmailBlock, { kind: 'paragraph' }>): string {
  const color = block.muted ? COLOR.muted : COLOR.ink;
  const size = block.muted ? '13px' : '15px';
  return `<p style="margin:0 0 16px;color:${color};font-size:${size};line-height:1.6">${escapeHtml(block.text)}</p>`;
}

function renderDetails(block: Extract<EmailBlock, { kind: 'details' }>): string {
  const title = block.title
    ? `<p style="margin:0 0 8px;color:${COLOR.faint};font-size:12px;letter-spacing:.08em;text-transform:uppercase">${escapeHtml(block.title)}</p>`
    : '';
  const rows = block.rows
    .map(
      (row, index) => `<tr>
<td style="padding:8px 12px;border-top:${index === 0 ? '0' : `1px solid ${COLOR.border}`};color:${COLOR.muted};font-size:13px;width:38%;vertical-align:top">${escapeHtml(row.label)}</td>
<td style="padding:8px 12px;border-top:${index === 0 ? '0' : `1px solid ${COLOR.border}`};color:${COLOR.ink};font-size:14px;font-weight:600;vertical-align:top">${escapeHtml(row.value)}</td>
</tr>`
    )
    .join('');
  return `${title}<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border:1px solid ${COLOR.border};border-radius:8px;border-collapse:separate;margin:0 0 20px">${rows}</table>`;
}

function renderCta(block: Extract<EmailBlock, { kind: 'cta' }>): string {
  const href = safeUrl(block.url);
  const helper = block.helper
    ? `<p style="margin:0 0 12px;color:${COLOR.muted};font-size:12px;line-height:1.5">${escapeHtml(block.helper)}</p>`
    : '';
  /*
   * El botón es una tabla con `bgcolor`: Outlook ignora `background` en un <a>
   * con padding y dejaría un enlace suelto sin fondo. Debajo se repite la URL en
   * texto porque hay clientes (y reenvíos a WhatsApp) que descartan el enlace.
   */
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px">
<tr><td bgcolor="${COLOR.accent}" style="border-radius:999px">
<a href="${href}" style="display:inline-block;padding:15px 34px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:700;color:${COLOR.accentInk};text-decoration:none;border-radius:999px">${escapeHtml(block.label)}</a>
</td></tr></table>
${helper}<p style="margin:0 0 20px;color:${COLOR.faint};font-size:12px;line-height:1.5;word-break:break-all">Si el botón no funciona, copia esta dirección en tu navegador:<br/><a href="${href}" style="color:${COLOR.link}">${href}</a></p>`;
}

function renderList(block: Extract<EmailBlock, { kind: 'list' }>): string {
  const title = block.title
    ? `<p style="margin:0 0 8px;color:${COLOR.ink};font-size:15px;font-weight:700">${escapeHtml(block.title)}</p>`
    : '';
  const tag = block.ordered ? 'ol' : 'ul';
  const items = block.items
    .map(
      (item) =>
        `<li style="margin:0 0 6px;color:${COLOR.ink};font-size:14px;line-height:1.5">${escapeHtml(item)}</li>`
    )
    .join('');
  return `${title}<${tag} style="margin:0 0 20px;padding-left:20px">${items}</${tag}>`;
}

function renderCallout(block: Extract<EmailBlock, { kind: 'callout' }>): string {
  const tone = TONE[block.tone] ?? TONE.info;
  const title = block.title
    ? `<p style="margin:0 0 4px;color:${tone.ink};font-size:14px;font-weight:700">${escapeHtml(block.title)}</p>`
    : '';
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;margin:0 0 20px">
<tr><td bgcolor="${tone.bg}" style="padding:14px 16px;border:1px solid ${tone.border};border-radius:8px">
${title}<p style="margin:0;color:${tone.ink};font-size:14px;line-height:1.5">${escapeHtml(block.text)}</p>
</td></tr></table>`;
}

function renderCode(block: Extract<EmailBlock, { kind: 'code' }>): string {
  const label = block.label
    ? `<p style="margin:0 0 6px;color:${COLOR.faint};font-size:12px;letter-spacing:.08em;text-transform:uppercase">${escapeHtml(block.label)}</p>`
    : '';
  const helper = block.helper
    ? `<p style="margin:8px 0 0;color:${COLOR.muted};font-size:12px;line-height:1.5">${escapeHtml(block.helper)}</p>`
    : '';
  return `${label}<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;margin:0 0 20px">
<tr><td bgcolor="#fafafa" style="padding:14px 16px;border:1px dashed ${COLOR.border};border-radius:8px;text-align:center">
<span style="font-family:'Courier New',Courier,monospace;font-size:20px;font-weight:700;letter-spacing:.12em;color:${COLOR.ink}">${escapeHtml(block.value)}</span>
</td></tr></table>${helper}`;
}

function renderEvent(block: Extract<EmailBlock, { kind: 'event' }>): string {
  const eyebrow = block.eyebrow
    ? `<p style="margin:0 0 8px;color:${COLOR.goldSoft};font-size:11px;font-weight:700;letter-spacing:.24em;text-transform:uppercase">${escapeHtml(block.eyebrow)}</p>`
    : '';
  const venue = block.venue
    ? `<p style="margin:4px 0 0;color:#b9b0a5;font-size:14px;line-height:1.5">${escapeHtml(block.venue)}</p>`
    : '';
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;margin:0 0 22px">
<tr><td bgcolor="${COLOR.night}" style="padding:22px 22px 20px;border-radius:14px;border-left:4px solid ${COLOR.gold}">
${eyebrow}<p style="margin:0;color:#ffffff;font-size:24px;font-weight:800;line-height:1.2">${escapeHtml(block.title)}</p>
<p style="margin:10px 0 0;color:${COLOR.goldSoft};font-size:15px;font-weight:700;line-height:1.4">${escapeHtml(block.when)}</p>${venue}
</td></tr></table>`;
}

function renderTickets(block: Extract<EmailBlock, { kind: 'tickets' }>): string {
  const title = block.title
    ? `<p style="margin:0 0 8px;color:${COLOR.faint};font-size:12px;letter-spacing:.08em;text-transform:uppercase">${escapeHtml(block.title)}</p>`
    : '';
  const rows = block.items
    .map(
      (item, index) => `<tr>
<td style="padding:12px 14px;border-top:${index === 0 ? '0' : `1px dashed ${COLOR.border}`};color:${COLOR.ink};font-size:15px;font-weight:700;vertical-align:middle"><span style="color:${COLOR.gold}">&#9733;</span>&nbsp; ${escapeHtml(item.label)}</td>
<td align="right" style="padding:12px 14px;border-top:${index === 0 ? '0' : `1px dashed ${COLOR.border}`};color:${COLOR.link};font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;vertical-align:middle;white-space:nowrap">${escapeHtml(item.tag ?? '')}</td>
</tr>`
    )
    .join('');
  return `${title}<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border:1px solid ${COLOR.border};border-radius:12px;border-collapse:separate;background-color:#faf8f5;margin:0 0 20px">${rows}</table>`;
}

function renderBlockHtml(block: EmailBlock): string {
  switch (block.kind) {
    case 'event':
      return renderEvent(block);
    case 'tickets':
      return renderTickets(block);
    case 'paragraph':
      return renderParagraph(block);
    case 'details':
      return renderDetails(block);
    case 'cta':
      return renderCta(block);
    case 'list':
      return renderList(block);
    case 'callout':
      return renderCallout(block);
    case 'code':
      return renderCode(block);
    case 'divider':
      return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;margin:0 0 20px"><tr><td style="border-top:1px solid ${COLOR.border};font-size:0;line-height:0">&nbsp;</td></tr></table>`;
    default:
      return '';
  }
}

// ==================== BLOQUES → TEXTO PLANO ====================

function renderBlockText(block: EmailBlock): string[] {
  switch (block.kind) {
    case 'event':
      return [
        ...(block.eyebrow ? [block.eyebrow.toUpperCase()] : []),
        block.title,
        block.when,
        ...(block.venue ? [block.venue] : []),
        '',
      ];
    case 'tickets': {
      const lines = block.title ? [block.title.toUpperCase()] : [];
      for (const item of block.items)
        lines.push(`  * ${item.label}${item.tag ? ` (${item.tag})` : ''}`);
      lines.push('');
      return lines;
    }
    case 'paragraph':
      return [block.text, ''];
    case 'details': {
      const lines = block.title ? [block.title.toUpperCase()] : [];
      for (const row of block.rows) lines.push(`  ${row.label}: ${row.value}`);
      lines.push('');
      return lines;
    }
    case 'cta':
      return [`${block.label}: ${block.url}`, ...(block.helper ? [block.helper] : []), ''];
    case 'list': {
      const lines = block.title ? [block.title] : [];
      block.items.forEach((item, i) =>
        lines.push(`  ${block.ordered ? `${i + 1}.` : '-'} ${item}`)
      );
      lines.push('');
      return lines;
    }
    case 'callout':
      return [`** ${block.title ? `${block.title}: ` : ''}${block.text}`, ''];
    case 'code':
      return [
        `${block.label ?? 'Código'}: ${block.value}`,
        ...(block.helper ? [block.helper] : []),
        '',
      ];
    case 'divider':
      return ['------------------------------------------------------------', ''];
    default:
      return [];
  }
}

// ==================== DOCUMENTO COMPLETO ====================

/**
 * Convierte el documento en el par HTML/texto que espera `MailService`.
 *
 * El `preheader` va en un span oculto al principio del cuerpo: es el texto que
 * la bandeja enseña junto al asunto. Sin él, Gmail muestra el primer contenido
 * que encuentre (normalmente el logo) y todos los correos se ven iguales.
 */
export function renderEmailDocument(doc: EmailDocument): RenderedEmail {
  const body = doc.blocks.map(renderBlockHtml).join('\n');
  const footer = doc.footerNote
    ? `<p style="margin:0 0 8px;color:${COLOR.faint};font-size:12px;line-height:1.5">${escapeHtml(doc.footerNote)}</p>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="es" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<meta name="x-apple-disable-message-reformatting"/>
<title>${escapeHtml(doc.subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:${COLOR.page};-webkit-text-size-adjust:100%">
<span style="display:none!important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;overflow:hidden;mso-hide:all">${escapeHtml(doc.preheader)}</span>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;background-color:${COLOR.page}">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${BODY_WIDTH}" style="width:100%;max-width:${BODY_WIDTH}px;background-color:${COLOR.card};border:1px solid ${COLOR.border};border-radius:16px;overflow:hidden">
<tr><td bgcolor="${COLOR.night}" align="center" style="padding:22px 28px 18px;border-radius:16px 16px 0 0;border-bottom:3px solid ${COLOR.gold}">
<p style="margin:0;font-family:'Snell Roundhand','Apple Chancery','Brush Script MT',cursive;font-size:38px;line-height:1;font-style:italic;color:#ffffff">Black</p>
<p style="margin:4px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:700;letter-spacing:.5em;color:${COLOR.goldSoft}">&#9733; TICKET &#9733;</p>
</td></tr>
<tr><td style="padding:28px 28px 8px;font-family:Arial,Helvetica,sans-serif">
<h1 style="margin:0 0 18px;font-size:24px;line-height:1.25;color:${COLOR.ink}">${escapeHtml(doc.heading)}</h1>
${body}
</td></tr>
<tr><td style="padding:8px 28px 24px;font-family:Arial,Helvetica,sans-serif;border-top:1px solid ${COLOR.border}">
${footer}
<p style="margin:8px 0 0;color:${COLOR.faint};font-size:12px;line-height:1.5">Este es un correo transaccional relacionado con tu compra; no es publicidad y no puede darse de baja.</p>
</td></tr>
</table>
<p style="margin:16px 0 0;font-family:Arial,Helvetica,sans-serif;color:${COLOR.faint};font-size:11px;letter-spacing:.06em">${BRAND_NAME} · blackticketapp.com</p>
</td></tr>
</table>
</body>
</html>`;

  const textLines = [
    BRAND_NAME.toUpperCase(),
    '',
    doc.heading,
    '',
    ...doc.blocks.flatMap(renderBlockText),
    '------------------------------------------------------------',
    ...(doc.footerNote ? [doc.footerNote] : []),
    'Correo transaccional relacionado con tu compra.',
  ];
  // Se colapsan los saltos triples que dejan los bloques al concatenarse.
  const text = textLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { subject: doc.subject, html, text };
}
