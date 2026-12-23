import { OperationError } from "../types";
import { formatIp } from "./ip";

/**
 * Network captures (tcpdump, Wireshark) → one row per packet. Reads pcap and pcapng, either byte order;
 * decodes Ethernet (with VLAN tags), Linux "any" and raw IP captures, then IPv4 / IPv6 and the TCP and UDP ports.
 */

interface Packet {
  /** Seconds since 1970, as text: a number would lose the nanoseconds. */
  time: string;
  linkType: number;
  /** Length on the network; the capture may hold only the start. */
  length: number;
  data: DataView;
}

export const PACKET_COLUMNS = ["number", "time", "source", "destination", "protocol", "source_port", "destination_port", "tcp_flags", "length"];

const seconds = (units: bigint, unitsPerSecond: bigint) =>
  `${units / unitsPerSecond}.${(units % unitsPerSecond).toString().padStart(unitsPerSecond.toString().length - 1, "0")}`;

function readPcap(view: DataView): Packet[] {
  const magic = view.getUint32(0, true);
  const little = magic === 0xa1b2c3d4 || magic === 0xa1b23c4d;
  const unitsPerSecond = [0xa1b23c4d, 0x4d3cb2a1].includes(magic) ? 1_000_000_000n : 1_000_000n;
  const linkType = view.getUint32(20, little) & 0xffff;
  const packets: Packet[] = [];
  let offset = 24;
  // A capture that was interrupted ends with a partial packet: what comes before is still good.
  while (offset + 16 <= view.byteLength) {
    const captured = view.getUint32(offset + 8, little);
    if (offset + 16 + captured > view.byteLength) break;
    const time = BigInt(view.getUint32(offset, little)) * unitsPerSecond + BigInt(view.getUint32(offset + 4, little));
    packets.push({
      time: seconds(time, unitsPerSecond),
      linkType,
      length: view.getUint32(offset + 12, little),
      data: new DataView(view.buffer, view.byteOffset + offset + 16, captured),
    });
    offset += 16 + captured;
  }
  return packets;
}

/** Units per second of a pcapng interface: its if_tsresol option (9), microseconds by default. */
function timeResolution(view: DataView, start: number, end: number, little: boolean): bigint {
  for (let offset = start; offset + 4 <= end; ) {
    const code = view.getUint16(offset, little);
    const length = view.getUint16(offset + 2, little);
    if (code === 0) break;
    if (code === 9 && length === 1) {
      const value = view.getUint8(offset + 4);
      return value & 0x80 ? 1n << BigInt(value & 0x7f) : 10n ** BigInt(value);
    }
    offset += 4 + Math.ceil(length / 4) * 4;
  }
  return 1_000_000n;
}

function readPcapng(view: DataView): Packet[] {
  const packets: Packet[] = [];
  let interfaces: { linkType: number; unitsPerSecond: bigint }[] = [];
  let little = true;
  let offset = 0;
  while (offset + 12 <= view.byteLength) {
    const isSection = view.getUint32(offset, true) === 0x0a0d0d0a; // reads the same in both byte orders
    if (isSection) {
      little = view.getUint32(offset + 8, true) === 0x1a2b3c4d;
      interfaces = [];
    }
    const type = view.getUint32(offset, little);
    const size = view.getUint32(offset + 4, little);
    if (size < 12 || offset + size > view.byteLength) break;
    const body = offset + 8;
    if (type === 1 && size >= 20) {
      interfaces.push({ linkType: view.getUint16(body, little), unitsPerSecond: timeResolution(view, body + 8, offset + size - 4, little) });
    } else if (type === 6 && size >= 32) {
      const source = interfaces[view.getUint32(body, little)];
      const captured = view.getUint32(body + 12, little);
      if (source && body + 20 + captured <= offset + size) {
        const time = (BigInt(view.getUint32(body + 4, little)) << 32n) | BigInt(view.getUint32(body + 8, little));
        packets.push({
          time: seconds(time, source.unitsPerSecond),
          linkType: source.linkType,
          length: view.getUint32(body + 16, little),
          data: new DataView(view.buffer, view.byteOffset + body + 20, captured),
        });
      }
    }
    offset += size;
  }
  return packets;
}

const PROTOCOLS: Record<number, string> = { 1: "ICMP", 2: "IGMP", 6: "TCP", 17: "UDP", 47: "GRE", 50: "ESP", 58: "ICMPv6", 89: "OSPF", 132: "SCTP" };
const ETHER_TYPES: Record<number, string> = { 0x0806: "ARP", 0x88cc: "LLDP", 0x8863: "PPPoE", 0x8864: "PPPoE", 0x888e: "802.1X" };
const TCP_FLAGS = ["FIN", "SYN", "RST", "PSH", "ACK", "URG"];

const hex = (value: number) => `0x${value.toString(16).padStart(4, "0")}`;

/** Skips the link header: the type of what follows, and where it starts. */
function networkLayer(data: DataView, linkType: number): { etherType: number; offset: number } | undefined {
  if (linkType === 1 || linkType === 113) {
    let offset = linkType === 1 ? 12 : 14; // Ethernet, Linux "any" (SLL)
    let etherType = data.getUint16(offset);
    while (etherType === 0x8100 || etherType === 0x88a8) {
      offset += 4; // VLAN tag
      etherType = data.getUint16(offset);
    }
    return { etherType, offset: offset + 2 };
  }
  if (linkType === 276) return { etherType: data.getUint16(0), offset: 20 }; // Linux "any", version 2
  // 101, 228, 229: raw IP; 0 and 108: BSD loopback, 4 bytes before the IP packet.
  if ([0, 101, 108, 228, 229].includes(linkType)) {
    const offset = linkType === 0 || linkType === 108 ? 4 : 0;
    return { etherType: data.getUint8(offset) >> 4 === 6 ? 0x86dd : 0x0800, offset };
  }
  return undefined;
}

/** Source, destination, protocol, ports and TCP flags. Reads past the captured bytes throw a RangeError. */
function decode(data: DataView, linkType: number): string[] {
  const layer = networkLayer(data, linkType);
  if (!layer) return ["", "", `link type ${linkType}`, "", "", ""];
  const { etherType, offset } = layer;
  const isIpv4 = etherType === 0x0800;
  if (!isIpv4 && etherType !== 0x86dd) return ["", "", ETHER_TYPES[etherType] ?? hex(etherType), "", "", ""];

  const address = (at: number) => {
    let value = 0n;
    for (let index = 0; index < (isIpv4 ? 4 : 16); index++) value = value * 256n + BigInt(data.getUint8(at + index));
    return formatIp({ version: isIpv4 ? 4 : 6, value });
  };
  const [source, destination] = isIpv4 ? [address(offset + 12), address(offset + 16)] : [address(offset + 8), address(offset + 24)];
  let protocol = data.getUint8(offset + (isIpv4 ? 9 : 6));
  let transport = offset + (isIpv4 ? (data.getUint8(offset) & 0x0f) * 4 : 40);
  // IPv6 extension headers: hop-by-hop, routing, destination options.
  while (!isIpv4 && [0, 43, 60].includes(protocol) && transport + 2 <= data.byteLength) {
    protocol = data.getUint8(transport);
    transport += (data.getUint8(transport + 1) + 1) * 8;
  }
  const name = PROTOCOLS[protocol] ?? `IP ${protocol}`;
  // Only the first fragment of a packet holds the ports.
  const isLaterFragment = isIpv4 && (data.getUint16(offset + 6) & 0x1fff) !== 0;
  const hasPorts = [6, 17, 132].includes(protocol) && !isLaterFragment && transport + 4 <= data.byteLength;
  if (!hasPorts) return [source!, destination!, name, "", "", ""];
  const bits = protocol === 6 && transport + 14 <= data.byteLength ? data.getUint8(transport + 13) : 0;
  const flags = TCP_FLAGS.filter((_, bit) => bits & (1 << bit)).join(" ");
  return [source!, destination!, name, String(data.getUint16(transport)), String(data.getUint16(transport + 2)), flags];
}

/** One row per packet, in the order of PACKET_COLUMNS. */
export function packetRows(bytes: Uint8Array): string[][] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.byteLength < 24) throw new OperationError("Cette capture réseau est vide.");
  const packets = view.getUint32(0, true) === 0x0a0d0d0a ? readPcapng(view) : readPcap(view);
  return packets.map(({ time, linkType, length, data }, index) => {
    let fields: string[];
    try {
      fields = decode(data, linkType);
    } catch {
      fields = ["", "", "truncated", "", "", ""];
    }
    return [String(index + 1), time, ...fields, String(length)];
  });
}
