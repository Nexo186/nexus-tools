'use strict';

/**
 * Minimal uncompressed BMP codec (24/32-bit, plus 8-bit palettes) so the
 * image toolkit can read and write BMP on every platform without native
 * platform codecs.
 */

function decodeBmp(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 54 || buffer.toString('ascii', 0, 2) !== 'BM') {
    throw new Error('Not a BMP file');
  }
  const pixelOffset = buffer.readUInt32LE(10);
  const dibSize = buffer.readUInt32LE(14);
  if (dibSize < 40) throw new Error('Unsupported BMP header');
  const width = buffer.readInt32LE(18);
  const rawHeight = buffer.readInt32LE(22);
  const planes = buffer.readUInt16LE(26);
  const bpp = buffer.readUInt16LE(28);
  const compression = buffer.readUInt32LE(30);
  if (width <= 0 || rawHeight === 0 || planes !== 1) throw new Error('Invalid BMP dimensions');
  if (![0, 3].includes(compression)) throw new Error('Compressed BMP files are not supported');
  const height = Math.abs(rawHeight);
  const topDown = rawHeight < 0;
  if (width * height > 200_000_000) throw new Error('BMP image is too large');

  const palette = [];
  if (bpp <= 8) {
    const count = buffer.readUInt32LE(46) || 1 << bpp;
    const start = 14 + dibSize;
    for (let i = 0; i < count; i += 1) {
      const offset = start + i * 4;
      if (offset + 3 >= buffer.length) break;
      palette.push([buffer[offset + 2], buffer[offset + 1], buffer[offset]]);
    }
  }

  const rowSize = Math.floor((bpp * width + 31) / 32) * 4;
  if (pixelOffset + rowSize * height > buffer.length) throw new Error('BMP pixel data is truncated');
  const rgba = Buffer.alloc(width * height * 4);
  let anyAlpha = false;

  for (let y = 0; y < height; y += 1) {
    const sourceY = topDown ? y : height - 1 - y;
    const row = pixelOffset + sourceY * rowSize;
    for (let x = 0; x < width; x += 1) {
      const target = (y * width + x) * 4;
      if (bpp === 24) {
        const source = row + x * 3;
        rgba[target] = buffer[source + 2];
        rgba[target + 1] = buffer[source + 1];
        rgba[target + 2] = buffer[source];
        rgba[target + 3] = 255;
      } else if (bpp === 32) {
        const source = row + x * 4;
        rgba[target] = buffer[source + 2];
        rgba[target + 1] = buffer[source + 1];
        rgba[target + 2] = buffer[source];
        const alpha = buffer[source + 3];
        rgba[target + 3] = alpha;
        if (alpha !== 0) anyAlpha = true;
      } else if (bpp === 8) {
        const color = palette[buffer[row + x]] || [0, 0, 0];
        rgba[target] = color[0];
        rgba[target + 1] = color[1];
        rgba[target + 2] = color[2];
        rgba[target + 3] = 255;
      } else {
        throw new Error(`Unsupported BMP bit depth: ${bpp}`);
      }
    }
  }
  if (bpp === 32 && !anyAlpha) {
    for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  }
  return { data: rgba, width, height, channels: 4 };
}

function encodeBmp({ data, width, height, channels }) {
  if (!Buffer.isBuffer(data) || !width || !height) throw new Error('Invalid image data');
  if (![1, 3, 4].includes(channels)) throw new Error('Unsupported channel count');
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const pixelBytes = rowSize * height;
  const fileSize = 54 + pixelBytes;
  const out = Buffer.alloc(fileSize);
  out.write('BM', 0, 'ascii');
  out.writeUInt32LE(fileSize, 2);
  out.writeUInt32LE(0, 6);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(width, 18);
  out.writeInt32LE(height, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  out.writeUInt32LE(0, 30);
  out.writeUInt32LE(pixelBytes, 34);
  out.writeInt32LE(2835, 38);
  out.writeInt32LE(2835, 42);
  out.writeUInt32LE(0, 46);
  out.writeUInt32LE(0, 50);

  for (let y = 0; y < height; y += 1) {
    const sourceY = height - 1 - y;
    const row = 54 + y * rowSize;
    for (let x = 0; x < width; x += 1) {
      const source = (sourceY * width + x) * channels;
      let r = data[source];
      let g = channels >= 3 ? data[source + 1] : r;
      let b = channels >= 3 ? data[source + 2] : r;
      const alpha = channels === 4 ? data[source + 3] / 255 : 1;
      if (alpha < 1) {
        r = Math.round(r * alpha + 255 * (1 - alpha));
        g = Math.round(g * alpha + 255 * (1 - alpha));
        b = Math.round(b * alpha + 255 * (1 - alpha));
      }
      const target = row + x * 3;
      out[target] = b;
      out[target + 1] = g;
      out[target + 2] = r;
    }
  }
  return out;
}

module.exports = { decodeBmp, encodeBmp };
