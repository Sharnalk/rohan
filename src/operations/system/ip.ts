import { OperationError } from "../types";

/** IPv4 and IPv6 addresses as one big number: subnet arithmetic is then the same for both. */
export interface IpAddress {
  version: 4 | 6;
  value: bigint;
}

export function parseIp(text: string): IpAddress {
  const parts = text.split(".");
  if (parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)) {
    return { version: 4, value: parts.reduce((total, part) => total * 256n + BigInt(part), 0n) };
  }
  if (text.includes(":") && URL.canParse(`http://[${text}]/`)) {
    // The URL parser checks the address and writes it in its short form: "2001:db8::1".
    const [head = "", tail] = new URL(`http://[${text}]/`).hostname.slice(1, -1).split("::");
    const left = head ? head.split(":") : [];
    const right = tail ? tail.split(":") : [];
    const groups = [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right];
    return { version: 6, value: groups.reduce((total, group) => total * 65536n + BigInt(`0x${group}`), 0n) };
  }
  throw new OperationError(`« ${text} » n'est pas une adresse IPv4 ou IPv6.`);
}

export function formatIp({ version, value }: IpAddress): string {
  if (version === 4) return [24n, 16n, 8n, 0n].map((shift) => (value >> shift) & 255n).join(".");
  const groups = value.toString(16).padStart(32, "0").match(/.{4}/g)!;
  return new URL(`http://[${groups.join(":")}]/`).hostname.slice(1, -1);
}

const ranges = (...list: [string, string][]) => list.map(([cidr, name]) => ({ ...parseCidr(cidr), name }));

export function parseCidr(text: string): { address: IpAddress; prefix: number; bits: number } {
  const [ip = "", length] = text.trim().split("/");
  const address = parseIp(ip.trim());
  const bits = address.version === 4 ? 32 : 128;
  if (length === undefined) return { address, prefix: bits, bits };
  // "255.255.255.0" is accepted as well as "24".
  const prefix = length.includes(".") ? maskLength(parseIp(length.trim()).value) : /^\d{1,3}$/.test(length.trim()) ? Number(length) : NaN;
  if (!(prefix >= 0 && prefix <= bits)) throw new OperationError(`« /${length} » n'est pas un masque valide.`);
  return { address, prefix, bits };
}

/** 255.255.255.0 → 24; NaN when the ones are not all on the left. */
function maskLength(mask: bigint): number {
  const binary = mask.toString(2).padStart(32, "0");
  return /^1*0*$/.test(binary) ? binary.replaceAll("0", "").length : NaN;
}

/** Ranges with a special role (IANA registries), the most precise first. */
let specialRanges: ReturnType<typeof ranges> | undefined;

function scopeOf(address: IpAddress): string {
  specialRanges ??= ranges(
    ["0.0.0.0/8", "this network"], ["10.0.0.0/8", "private (RFC 1918)"], ["172.16.0.0/12", "private (RFC 1918)"], ["192.168.0.0/16", "private (RFC 1918)"],
    ["100.64.0.0/10", "shared, carrier NAT (RFC 6598)"], ["127.0.0.0/8", "loopback"], ["169.254.0.0/16", "link-local"],
    ["192.0.2.0/24", "documentation"], ["198.51.100.0/24", "documentation"], ["203.0.113.0/24", "documentation"],
    ["224.0.0.0/4", "multicast"], ["240.0.0.0/4", "reserved"],
    ["::1/128", "loopback"], ["::/128", "unspecified"], ["::ffff:0:0/96", "IPv4-mapped"], ["fc00::/7", "private, unique local (RFC 4193)"],
    ["fe80::/10", "link-local"], ["ff00::/8", "multicast"], ["2001:db8::/32", "documentation"],
  );
  const match = specialRanges.find((range) => {
    const shift = BigInt(range.bits - range.prefix);
    return range.address.version === address.version && range.address.value >> shift === address.value >> shift;
  });
  return match?.name ?? "public";
}

/** Everything about a network such as 192.168.1.0/24, for the subnet calculator. */
export function describeNetwork(text: string): Record<string, string | number> {
  const { address, prefix, bits } = parseCidr(text);
  const { version } = address;
  const size = 1n << BigInt(bits - prefix);
  const first = address.value - (address.value % size);
  const last = first + size - 1n;
  const show = (value: bigint) => formatIp({ version, value });
  // IPv4 keeps the first address for the network and the last for broadcast, except in /31 (RFC 3021) and /32.
  const reservesEnds = version === 4 && prefix < 31;
  const mask = (1n << BigInt(bits)) - size;

  return {
    address: show(address.value),
    network: `${show(first)}/${prefix}`,
    ...(version === 4 ? { netmask: show(mask), wildcard: show(size - 1n) } : {}),
    ...(reservesEnds ? { broadcast: show(last) } : {}),
    firstHost: show(reservesEnds ? first + 1n : first),
    lastHost: show(reservesEnds ? last - 1n : last),
    hosts: (reservesEnds ? size - 2n : size).toString(),
    scope: scopeOf(address),
    decimal: address.value.toString(),
    hexadecimal: `0x${address.value.toString(16).padStart(bits / 4, "0")}`,
    ...(version === 4 ? { binary: address.value.toString(2).padStart(32, "0").match(/.{8}/g)!.join("."), ipv6Mapped: `::ffff:${show(address.value)}` } : {}),
  };
}

/** Above this many subnets, the list would freeze the page. */
const MAX_SUBNETS = 4096;

export function splitNetwork(text: string, newPrefix: number): string[] {
  const { address, prefix, bits } = parseCidr(text);
  if (!Number.isInteger(newPrefix) || newPrefix < prefix || newPrefix > bits) {
    throw new OperationError(`Pour diviser ce réseau, choisissez un masque entre /${prefix} et /${bits}.`);
  }
  if (newPrefix - prefix > Math.log2(MAX_SUBNETS)) throw new OperationError(`Cela ferait plus de ${MAX_SUBNETS} sous-réseaux.`);
  const size = 1n << BigInt(bits - prefix);
  const step = 1n << BigInt(bits - newPrefix);
  const first = address.value - (address.value % size);
  return Array.from({ length: 2 ** (newPrefix - prefix) }, (_, index) => `${formatIp({ version: address.version, value: first + BigInt(index) * step })}/${newPrefix}`);
}
