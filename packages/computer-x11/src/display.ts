import { X11CaptureError, X11UnavailableError } from "./errors.js";

export interface DisplayBounds {
  width: number;
  height: number;
}

/** Parses `xdotool getdisplaygeometry`, which reports "WIDTH HEIGHT". */
export function parseDisplayGeometry(output: string): DisplayBounds {
  const match = /^\s*(\d+)(?:x|\s+)(\d+)\s*$/.exec(output);
  if (!match) throw new X11UnavailableError("The X11 display geometry could not be read.");
  const width = Number.parseInt(match[1] ?? "", 10);
  const height = Number.parseInt(match[2] ?? "", 10);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new X11UnavailableError("The X11 display reported invalid dimensions.");
  }
  return { width, height };
}

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Reads image dimensions from a PNG IHDR chunk without decoding the image. */
export function readPngDimensions(buffer: Buffer): { width: number; height: number } {
  if (
    buffer.length < 24
    || !buffer.subarray(0, 8).equals(pngSignature)
    || buffer.subarray(12, 16).toString("ascii") !== "IHDR"
  ) {
    throw new X11CaptureError("The screen capture was not a valid PNG image.");
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (width < 1 || height < 1) throw new X11CaptureError("The screen capture had invalid dimensions.");
  return { width, height };
}
