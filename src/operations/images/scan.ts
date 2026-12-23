/**
 * Turns the photo of a sheet of paper into a flat, clean page: the four corners become a rectangle, and the uneven
 * light of the room is removed. Works on plain pixel arrays (RGBA), so it can run and be tested without a canvas.
 */

export interface Pixels { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> }
export type Point = [number, number];
/** Top left, top right, bottom right, bottom left. */
export type Corners = [Point, Point, Point, Point];
export type ScanMode = "color" | "gray" | "black";

/** Left out on each side, as a share of the page: corners placed by hand let a thin line of the table in. */
const TRIM = 0.008;

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** The size of the flat page: the longest opposite sides, within `maxSide`. */
export function flatSize([topLeft, topRight, bottomRight, bottomLeft]: Corners, maxSide: number): { width: number; height: number } {
  const width = Math.max(distance(topLeft, topRight), distance(bottomLeft, bottomRight));
  const height = Math.max(distance(topLeft, bottomLeft), distance(topRight, bottomRight));
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** The projection that sends the unit square to the four corners (Heckbert): x = (a u + b v + c) / (g u + h v + 1). */
function squareToCorners([p0, p1, p2, p3]: Corners) {
  const dx1 = p1[0] - p2[0], dx2 = p3[0] - p2[0], sx = p0[0] - p1[0] + p2[0] - p3[0];
  const dy1 = p1[1] - p2[1], dy2 = p3[1] - p2[1], sy = p0[1] - p1[1] + p2[1] - p3[1];
  const determinant = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / determinant;
  const h = (dx1 * sy - sx * dy1) / determinant;
  return (u: number, v: number): Point => {
    const w = g * u + h * v + 1;
    return [
      ((p1[0] - p0[0] + g * p1[0]) * u + (p3[0] - p0[0] + h * p3[0]) * v + p0[0]) / w,
      ((p1[1] - p0[1] + g * p1[1]) * u + (p3[1] - p0[1] + h * p3[1]) * v + p0[1]) / w,
    ];
  };
}

export function flatten(source: Pixels, corners: Corners, maxSide = 3000): Pixels {
  const { width, height } = flatSize(corners, maxSide);
  const data = new Uint8ClampedArray(width * height * 4);
  const project = squareToCorners(corners);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [sourceX, sourceY] = project(TRIM + ((x + 0.5) / width) * (1 - 2 * TRIM), TRIM + ((y + 0.5) / height) * (1 - 2 * TRIM));
      // Between four pixels: their average, by distance.
      const left = Math.min(source.width - 1, Math.max(0, sourceX - 0.5));
      const top = Math.min(source.height - 1, Math.max(0, sourceY - 0.5));
      const x0 = Math.floor(left), y0 = Math.floor(top);
      const x1 = Math.min(source.width - 1, x0 + 1), y1 = Math.min(source.height - 1, y0 + 1);
      const fx = left - x0, fy = top - y0;
      const target = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel++) {
        const upper = source.data[(y0 * source.width + x0) * 4 + channel]! * (1 - fx) + source.data[(y0 * source.width + x1) * 4 + channel]! * fx;
        const lower = source.data[(y1 * source.width + x0) * 4 + channel]! * (1 - fx) + source.data[(y1 * source.width + x1) * 4 + channel]! * fx;
        data[target + channel] = upper * (1 - fy) + lower * fy;
      }
      data[target + 3] = 255;
    }
  }
  return { width, height, data };
}

/** Whitens the paper: each pixel is compared with the light around it. Changes the pixels in place. */
export function clean({ width, height, data }: Pixels, mode: ScanMode): void {
  // Sums of the light over any rectangle in four reads ("integral image").
  const light = new Float32Array(width * height);
  for (let index = 0; index < light.length; index++) light[index] = 0.299 * data[index * 4]! + 0.587 * data[index * 4 + 1]! + 0.114 * data[index * 4 + 2]!;
  const paper = brightNeighbours(light, width, height);

  for (let index = 0; index < light.length; index++) {
    const background = Math.max(1, paper[index]!);
    if (mode === "black") {
      const value = light[index]! < background * 0.78 ? 0 : 255;
      data.fill(value, index * 4, index * 4 + 3);
    } else if (mode === "gray") {
      data.fill(stretch(light[index]! / background), index * 4, index * 4 + 3);
    } else {
      for (let channel = 0; channel < 3; channel++) data[index * 4 + channel] = stretch(data[index * 4 + channel]! / background);
    }
  }
}

/** Paper (close to 1) becomes white, ink gets a little darker. */
const stretch = (ratio: number) => ((ratio - 0.1) / 0.82) * 255;

/**
 * The light of the paper around each pixel. The mean of a wide square, taken twice: the second time without the
 * pixels darker than the first mean, so that text and drawings do not count as paper.
 */
function brightNeighbours(light: Float32Array, width: number, height: number): Float32Array {
  const radius = Math.max(8, Math.round(Math.max(width, height) / 40));
  const first = boxMean(light, undefined, width, height, radius);
  const isPaper = new Uint8Array(light.length);
  for (let index = 0; index < light.length; index++) isPaper[index] = light[index]! >= first[index]! * 0.95 ? 1 : 0;
  return boxMean(light, isPaper, width, height, radius);
}

function boxMean(values: Float32Array, mask: Uint8Array | undefined, width: number, height: number, radius: number): Float32Array {
  const stride = width + 1;
  const sums = new Float64Array(stride * (height + 1));
  const counts = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    let rowCount = 0;
    for (let x = 0; x < width; x++) {
      const counted = mask ? mask[y * width + x]! : 1;
      rowSum += counted * values[y * width + x]!;
      rowCount += counted;
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1]! + rowSum;
      counts[(y + 1) * stride + x + 1] = counts[y * stride + x + 1]! + rowCount;
    }
  }
  const means = new Float32Array(values.length);
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - radius) * stride, bottom = Math.min(height, y + radius + 1) * stride;
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - radius), right = Math.min(width, x + radius + 1);
      const count = counts[bottom + right]! - counts[top + right]! - counts[bottom + left]! + counts[top + left]!;
      means[y * width + x] = count > 0 ? (sums[bottom + right]! - sums[top + right]! - sums[bottom + left]! + sums[top + left]!) / count : values[y * width + x]!;
    }
  }
  return means;
}
