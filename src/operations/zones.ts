import { type Options, stringOption } from "./types";

/** A rectangle drawn by the user, in fractions (0 to 1) of the page or image as shown, from its top-left corner. */
export interface Zone { x: number; y: number; width: number; height: number; /** PDF only, from 1. */ page?: number }

/** Options only hold simple values: the zones travel as JSON. */
export const writeZones = (zones: Zone[]): string => JSON.stringify(zones);

export function readZones(options: Options): Zone[] {
  const text = stringOption(options, "zones");
  return text ? (JSON.parse(text) as Zone[]) : [];
}

/** The zone in whole pixels, one pixel wider on each side so that no edge shows, and kept inside the picture. */
export function toPixels(zone: Zone, width: number, height: number): { x: number; y: number; width: number; height: number } {
  const left = Math.max(0, Math.floor(zone.x * width) - 1);
  const top = Math.max(0, Math.floor(zone.y * height) - 1);
  const right = Math.min(width, Math.ceil((zone.x + zone.width) * width) + 1);
  const bottom = Math.min(height, Math.ceil((zone.y + zone.height) * height) + 1);
  return { x: left, y: top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
}
