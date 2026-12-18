import type { KdsStationTicketDTO } from '@kitchenroof/shared-contracts';

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

/** Converts Unicode symbols/emojis to crisp CP437 ASCII safe for ESC/POS thermal heads. */
export function sanitizeThermalText(input: string): string {
  return input
    .replaceAll('₹', 'Rs.')
    .replaceAll('•', '-')
    .replaceAll('—', '-')
    .replaceAll('–', '-')
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function encodeAsciiBytes(text: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    bytes.push(text.charCodeAt(i) & 0x7f);
  }
  return bytes;
}

export function uint8ToBase64(bytes: Uint8Array): string {
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    const triple = (a << 16) | (b << 8) | c;
    out += B64[(triple >> 18) & 63];
    out += B64[(triple >> 12) & 63];
    out += i + 1 < bytes.length ? B64[(triple >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? B64[triple & 63] : '=';
  }
  return out;
}

function lineFeed(buf: number[], text: string): void {
  buf.push(...encodeAsciiBytes(sanitizeThermalText(text)), LF);
}

/**
 * Generates an 80mm thermal Kitchen Order Ticket (48 chars/line, ESC @ init,
 * inverted channel banner, bold item lines, allergy/modifier callouts, and partial cut).
 */
export function buildKot80mmPayload(params: {
  ticket: KdsStationTicketDTO;
  stationLabel: string;
  reprintNumber?: number;
}): { bytes: Uint8Array; base64: string; previewText: string } {
  const { ticket, stationLabel, reprintNumber } = params;
  const channel = ticket.channel ?? 'D2C';
  const extRef = ticket.externalDisplayId ?? ticket.orderNumber;
  const lines: string[] = [];
  const buf: number[] = [
    ESC, 0x40, // ESC @ Hardware Reset
  ];

  // Double-height + double-width centered order header
  buf.push(ESC, 0x61, 0x01); // Align center
  buf.push(GS, 0x21, 0x11); // 2x width & height
  const headerText = `#${ticket.orderNumber} ${channel}`;
  lineFeed(buf, headerText);
  lines.push(headerText);

  buf.push(GS, 0x21, 0x00); // Normal size
  if (reprintNumber && reprintNumber > 1) {
    buf.push(GS, 0x42, 0x01); // Inverted white-on-black
    const rep = `** REPRINT #${reprintNumber} **`;
    lineFeed(buf, rep);
    lines.push(rep);
    buf.push(GS, 0x42, 0x00);
  }

  if (ticket.isGeofenceHotFired) {
    buf.push(GS, 0x42, 0x01);
    const hf = '!! HOT FIRE - RIDER 2 MIN OUT !!';
    lineFeed(buf, hf);
    lines.push(hf);
    buf.push(GS, 0x42, 0x00);
  }

  lineFeed(buf, `STATION: ${stationLabel.toUpperCase()}`);
  lines.push(`STATION: ${stationLabel.toUpperCase()}`);
  if (extRef && extRef !== ticket.orderNumber) {
    lineFeed(buf, `REF: ${extRef} | ${ticket.customerDisplayMasked}`);
    lines.push(`REF: ${extRef} | ${ticket.customerDisplayMasked}`);
  }
  buf.push(ESC, 0x61, 0x00); // Align left

  const sep = '------------------------------------------------';
  lineFeed(buf, sep);
  lines.push(sep);

  for (const seg of ticket.brandSegments) {
    buf.push(ESC, 0x45, 0x01); // Bold on
    const brandHdr = `[BRAND: ${seg.brandName.toUpperCase()}]`;
    lineFeed(buf, brandHdr);
    lines.push(brandHdr);
    buf.push(ESC, 0x45, 0x00); // Bold off

    for (const item of seg.items) {
      const fssai = item.fssaiMark === 'VEG' ? '[V]' : item.fssaiMark === 'EGG' ? '[E]' : '[NV]';
      buf.push(ESC, 0x45, 0x01);
      const itemLine = `${item.quantity}x ${item.name} ${fssai}`;
      lineFeed(buf, itemLine);
      lines.push(itemLine);
      buf.push(ESC, 0x45, 0x00);

      for (const mod of item.selectedModifiers) {
        const modLine = `   >> ${mod.name}`;
        lineFeed(buf, modLine);
        lines.push(modLine);
      }
      if (item.comboTitle) {
        const comboLine = `   ++ MEAL: ${item.comboTitle}`;
        lineFeed(buf, comboLine);
        lines.push(comboLine);
      }
      if (item.specialInstructions) {
        buf.push(GS, 0x42, 0x01);
        const noteLine = `   !! NOTE: ${item.specialInstructions}`;
        lineFeed(buf, noteLine);
        lines.push(noteLine);
        buf.push(GS, 0x42, 0x00);
      }
    }
    lineFeed(buf, sep);
    lines.push(sep);
  }

  if (ticket.contactlessInstruction) {
    lineFeed(buf, `DROP: ${ticket.contactlessInstruction}`);
    lines.push(`DROP: ${ticket.contactlessInstruction}`);
  }
  const timeStamp = `PRINTED: ${new Date().toLocaleTimeString('en-IN')}`;
  lineFeed(buf, timeStamp);
  lines.push(timeStamp);

  buf.push(LF, LF, LF);
  buf.push(GS, 0x56, 0x42, 0x00); // Partial feed & cut

  const bytes = Uint8Array.from(buf);
  return {
    bytes,
    base64: uint8ToBase64(bytes),
    previewText: lines.join('\n'),
  };
}

/**
 * Generates a 58mm adhesive brand tamper-seal sticker (32 chars/line + native ESC/POS QR).
 */
export function buildBrandSticker58mmPayload(params: {
  ticket: KdsStationTicketDTO;
  brandName: string;
  bagIndex: number;
  totalBags: number;
  sealCode: string;
}): { bytes: Uint8Array; base64: string; previewText: string } {
  const { ticket, brandName, bagIndex, totalBags, sealCode } = params;
  const channel = ticket.channel ?? 'D2C';
  const lines: string[] = [];
  const buf: number[] = [ESC, 0x40, ESC, 0x61, 0x01]; // Init + center

  buf.push(ESC, 0x45, 0x01);
  lineFeed(buf, brandName.toUpperCase());
  lines.push(brandName.toUpperCase());
  buf.push(GS, 0x21, 0x01); // 2x height
  lineFeed(buf, `#${ticket.orderNumber} BAG ${bagIndex}/${totalBags}`);
  lines.push(`#${ticket.orderNumber} BAG ${bagIndex}/${totalBags}`);
  buf.push(GS, 0x21, 0x00);
  buf.push(ESC, 0x45, 0x00);

  const meta = `${channel} | SEAL: ${sealCode}`;
  lineFeed(buf, meta);
  lines.push(meta);

  if (ticket.rackSlot) {
    lineFeed(buf, `RACK SLOT: ${ticket.rackSlot}`);
    lines.push(`RACK SLOT: ${ticket.rackSlot}`);
  }

  // Native ESC/POS QR code encoding verification payload (`KR|ORDER|SEAL`)
  const qrData = sanitizeThermalText(`KR|${ticket.orderId}|${sealCode}`);
  const qrBytes = encodeAsciiBytes(qrData);
  const storeLen = qrBytes.length + 3;
  const pL = storeLen & 0xff;
  const pH = (storeLen >> 8) & 0xff;
  buf.push(GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00); // QR Model 2
  buf.push(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x05); // Module size 5
  buf.push(GS, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30, ...qrBytes); // Store data
  buf.push(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30); // Print QR

  buf.push(LF);
  lineFeed(buf, 'TAMPER SEAL VERIFIED');
  lines.push('TAMPER SEAL VERIFIED');
  buf.push(LF, LF, GS, 0x56, 0x42, 0x00);

  const bytes = Uint8Array.from(buf);
  return {
    bytes,
    base64: uint8ToBase64(bytes),
    previewText: lines.join('\n'),
  };
}
