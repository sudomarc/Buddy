import { deflateSync, inflateSync } from "node:zlib";

/**
 * Screenshots larger than this are losslessly recompressed before upload.
 * 1.5 MiB keeps a typical 1366x768 desktop PNG untouched while shrinking the
 * multi-megabyte captures that make provider image screening slow or fragile.
 * Dimensions never change, so pointer coordinates stay in screen space.
 */
export const SCREENSHOT_RECOMPRESS_THRESHOLD_BYTES = 1_572_864; // 1.5 MiB

export interface PreparedScreenshot {
  base64: string;
  bytesBefore: number;
  bytesAfter: number;
  compressed: boolean;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length, 0);
  header.write(type, 4, "ascii");
  const footer = Buffer.alloc(4);
  footer.writeUInt32BE(crc32(Buffer.concat([header.subarray(4), data])), 0);
  return Buffer.concat([header, data, footer]);
}

/**
 * Losslessly recompress a PNG screenshot for provider upload.
 *
 * The filtered scanlines are inflated and re-deflated at maximum level;
 * pixels and dimensions are bit-identical. Ancillary chunks (text, metadata)
 * are dropped. Anything unexpected returns the original image unchanged:
 * compression must never break a capture.
 */
export function compressScreenshotPng(
  base64: string,
  thresholdBytes: number = SCREENSHOT_RECOMPRESS_THRESHOLD_BYTES,
): PreparedScreenshot {
  const original = Buffer.from(base64, "base64");
  const unchanged: PreparedScreenshot = {
    base64,
    bytesBefore: original.length,
    bytesAfter: original.length,
    compressed: false,
  };
  if (original.length <= thresholdBytes) return unchanged;
  try {
    if (original.length < 8 || !original.subarray(0, 8).equals(PNG_SIGNATURE)) return unchanged;
    const kept: Buffer[] = [];
    const idat: Buffer[] = [];
    let offset = 8;
    let sawIhdr = false;
    let sawIend = false;
    while (offset + 12 <= original.length) {
      const length = original.readUInt32BE(offset);
      const type = original.toString("ascii", offset + 4, offset + 8);
      const dataStart = offset + 8;
      const dataEnd = dataStart + length;
      if (dataEnd + 4 > original.length) return unchanged;
      const data = original.subarray(dataStart, dataEnd);
      if (type === "IHDR") {
        sawIhdr = true;
        kept.push(chunk(type, Buffer.from(data)));
      } else if (type === "PLTE" || type === "tRNS") {
        kept.push(chunk(type, Buffer.from(data)));
      } else if (type === "IDAT") {
        idat.push(Buffer.from(data));
      } else if (type === "IEND") {
        sawIend = true;
        break;
      }
      offset = dataEnd + 4;
    }
    if (!sawIhdr || !sawIend || idat.length === 0) return unchanged;
    const rawScanlines = inflateSync(Buffer.concat(idat));
    const recompressed = Buffer.concat([
      PNG_SIGNATURE,
      ...kept,
      chunk("IDAT", deflateSync(rawScanlines, { level: 9 })),
      chunk("IEND", Buffer.alloc(0)),
    ]);
    if (recompressed.length >= original.length) return unchanged;
    return {
      base64: recompressed.toString("base64"),
      bytesBefore: original.length,
      bytesAfter: recompressed.length,
      compressed: true,
    };
  } catch {
    return unchanged;
  }
}
