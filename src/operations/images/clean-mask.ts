/** The compressed model leaves lone dots: each pixel takes the middle value of the 3 × 3 square around it. Edges stay sharp. */
export function cleanMask(mask: Float32Array, size: number): Float32Array<ArrayBuffer> {
  const clean = new Float32Array(mask.length);
  const around = new Float32Array(9);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let count = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nearX = Math.min(size - 1, Math.max(0, x + dx));
          const nearY = Math.min(size - 1, Math.max(0, y + dy));
          const value = mask[nearY * size + nearX]!;
          // Kept sorted as it fills: around.sort() takes 10 seconds for a million pixels.
          let place = count++;
          for (; place > 0 && around[place - 1]! > value; place--) around[place] = around[place - 1]!;
          around[place] = value;
        }
      }
      clean[y * size + x] = around[4]!;
    }
  }
  return clean;
}
