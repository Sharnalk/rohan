/**
 * Writes a .ico file whose images are PNGs (supported by every browser and by Windows Vista and later).
 * Layout: a 6-byte header, one 16-byte entry per image, then the PNG data.
 */
export function writeIco(images: { size: number; png: Uint8Array }[]): Uint8Array {
  const headerSize = 6 + 16 * images.length;
  const total = headerSize + images.reduce((sum, image) => sum + image.png.length, 0);
  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);
  view.setUint16(2, 1, true); // type: icon
  view.setUint16(4, images.length, true);

  let dataOffset = headerSize;
  images.forEach(({ size, png }, index) => {
    const entry = 6 + 16 * index;
    bytes[entry] = size >= 256 ? 0 : size; // 0 means 256
    bytes[entry + 1] = size >= 256 ? 0 : size;
    view.setUint16(entry + 4, 1, true); // color planes
    view.setUint16(entry + 6, 32, true); // bits per pixel
    view.setUint32(entry + 8, png.length, true);
    view.setUint32(entry + 12, dataOffset, true);
    bytes.set(png, dataOffset);
    dataOffset += png.length;
  });
  return bytes;
}
