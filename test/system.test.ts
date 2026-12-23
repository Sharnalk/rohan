import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ENGINES } from "../server/src/engines.ts";
import { detectBytes } from "../src/files/detect";
import { checkJob } from "../src/jobs/queue";
import { contactsCsv } from "../src/operations/data/contacts";
import { parseCsv } from "../src/operations/data/csv";
import { createIdentity } from "../src/operations/documents/pades";
import { pdfSign } from "../src/operations/documents/pdf-sign";
import { getOperation, OPERATIONS } from "../src/operations/registry";
import { describeNetwork, formatIp, parseIp, splitNetwork } from "../src/operations/system/ip";
import { packetRows } from "../src/operations/system/pcap";
import {
  certificateDecode, chmodCalculator, harCsv, hexDump, iniJson, numberBase, subnetCalculator, textEncoding, timestampConvert, urlParse,
} from "../src/operations/system/system-operations";
import { ALIASES } from "../src/files/detect";
import { defaultOptions, type FileOperation, OperationError, type TextOperation } from "../src/operations/types";

const context = { signal: new AbortController().signal, progress: () => {} };
const bytes = (...values: number[]) => new Uint8Array(values);
const ascii = (text: string) => new TextEncoder().encode(text);

/** Runs a text tool with its default options and reads its JSON. */
async function json(tool: TextOperation, input: string, options = {}): Promise<Record<string, unknown>> {
  return JSON.parse(await tool.run(input, { ...defaultOptions(tool), ...options })) as Record<string, unknown>;
}

async function output(tool: FileOperation, file: File, options = {}): Promise<{ name: string; text: string }> {
  const [result] = await tool.run([file], { ...defaultOptions(tool), ...options }, context);
  return { name: result!.name, text: await result!.blob.text() };
}

describe("IP addresses", () => {
  it("describes IPv4 networks", () => {
    expect(describeNetwork("192.168.1.10/24")).toMatchObject({
      network: "192.168.1.0/24", netmask: "255.255.255.0", wildcard: "0.0.0.255", broadcast: "192.168.1.255",
      firstHost: "192.168.1.1", lastHost: "192.168.1.254", hosts: "254", scope: "private (RFC 1918)", decimal: "3232235786",
    });
    expect(describeNetwork("10.0.0.1/255.255.0.0").network).toBe("10.0.0.0/16");
    expect(describeNetwork("8.8.8.8")).toMatchObject({ network: "8.8.8.8/32", hosts: "1", scope: "public" });
    expect(describeNetwork("10.0.0.4/31")).toMatchObject({ firstHost: "10.0.0.4", lastHost: "10.0.0.5", hosts: "2" });
    expect(describeNetwork("0.0.0.0/0")).toMatchObject({ netmask: "0.0.0.0", broadcast: "255.255.255.255" });
  });

  it("describes IPv6 networks", () => {
    expect(describeNetwork("2001:db8::ff/64")).toMatchObject({ network: "2001:db8::/64", lastHost: "2001:db8::ffff:ffff:ffff:ffff", scope: "documentation" });
    for (const address of ["::", "::1", "fe80::1", "1:2:3:4:5:6:7:8", "2001:db8::a:0:1"]) expect(formatIp(parseIp(address))).toBe(address);
  });

  it("splits networks and refuses nonsense", async () => {
    expect(splitNetwork("10.0.0.0/24", 26)).toEqual(["10.0.0.0/26", "10.0.0.64/26", "10.0.0.128/26", "10.0.0.192/26"]);
    expect((await json(subnetCalculator, "10.0.0.0/24", { split: "/25" })).subnets).toHaveLength(2);
    for (const bad of ["300.1.1.1", "10.0.0.0/33", "10.0.0.0/255.0.255.0", "hello", "1.2.3", "10.0.0.0/"]) expect(() => describeNetwork(bad), bad).toThrow(OperationError);
    expect(() => splitNetwork("10.0.0.0/8", 30)).toThrow(/4096/);
  });
});

/** An Ethernet frame with an IPv4 TCP SYN from 10.0.0.1:1234 to 10.0.0.2:443. */
const FRAME = [
  ...Array<number>(12).fill(0), 0x08, 0x00,
  0x45, 0, 0, 40, 0, 0, 0, 0, 64, 6, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2,
  0x04, 0xd2, 0x01, 0xbb, 0, 0, 0, 0, 0, 0, 0, 0, 0x50, 0x02, 0, 0, 0, 0, 0, 0,
];

describe("network captures", () => {
  const u32 = (value: number, little: boolean) => {
    const view = new DataView(new ArrayBuffer(4));
    view.setUint32(0, value, little);
    return [...new Uint8Array(view.buffer)];
  };
  const pcap = (little: boolean) => bytes(
    ...u32(0xa1b2c3d4, little), ...u32(0, little), ...u32(0, little), ...u32(0, little), ...u32(65535, little), ...u32(1, little),
    ...u32(1700000000, little), ...u32(42, little), ...u32(FRAME.length, little), ...u32(FRAME.length, little), ...FRAME,
  );
  const expected = ["1", "1700000000.000042", "10.0.0.1", "10.0.0.2", "TCP", "1234", "443", "SYN", String(FRAME.length)];

  it("reads pcap in both byte orders, and stops at a cut packet", () => {
    expect(packetRows(pcap(true))).toEqual([expected]);
    expect(packetRows(pcap(false))).toEqual([expected]);
    expect(packetRows(pcap(true).slice(0, -1))).toEqual([]);
    expect(detectBytes(pcap(true), "x.cap").format).toBe("pcap");
  });

  it("reads pcapng", () => {
    const block = (type: number, body: number[]) => {
      const padded = [...body, ...Array<number>((4 - (body.length % 4)) % 4).fill(0)];
      return [...u32(type, true), ...u32(padded.length + 12, true), ...padded, ...u32(padded.length + 12, true)];
    };
    const time = 1700000000000042n;
    const file = bytes(
      ...block(0x0a0d0d0a, [...u32(0x1a2b3c4d, true), 1, 0, 0, 0, ...Array<number>(8).fill(0xff)]),
      ...block(1, [1, 0, 0, 0, ...u32(65535, true)]),
      ...block(6, [...u32(0, true), ...u32(Number(time >> 32n), true), ...u32(Number(time & 0xffffffffn), true), ...u32(FRAME.length, true), ...u32(FRAME.length, true), ...FRAME]),
    );
    expect(packetRows(file)).toEqual([expected]);
    expect(detectBytes(file, "x").format).toBe("pcapng");
  });
});

describe("system tools", () => {
  it("converts timestamps between clocks", async () => {
    const expected = { utc: "2023-11-14T22:13:20.000Z", unixSeconds: "1700000000", windowsFiletime: "133444736000000000", dotnetTicks: "638355968000000000" };
    for (const input of ["1700000000", "1700000000000", "1700000000000000", "1700000000000000000", "133444736000000000", "638355968000000000", "2023-11-14T22:13:20Z"]) {
      expect(await json(timestampConvert, input), input).toMatchObject(expected);
    }
    await expect(timestampConvert.run("hier", { unit: "auto" })).rejects.toThrow(OperationError);
  });

  it("converts number bases", async () => {
    expect(await json(numberBase, "0xFF")).toMatchObject({ decimal: "255", binary: "0b11111111", octal: "0o377", bits: 8 });
    expect(await json(numberBase, "ff", { base: "0x" })).toMatchObject({ decimal: "255" });
    await expect(numberBase.run("12z", { base: "auto" })).rejects.toThrow(OperationError);
  });

  it("converts Unix permissions both ways", async () => {
    for (const [octal, symbolic] of [["755", "rwxr-xr-x"], ["644", "rw-r--r--"], ["4755", "rwsr-xr-x"], ["1777", "rwxrwxrwt"], ["2644", "rw-r-Sr--"], ["000", "---------"]]) {
      expect(await json(chmodCalculator, octal!)).toMatchObject({ octal, symbolic });
      expect(await json(chmodCalculator, `-${symbolic}`)).toMatchObject({ octal, symbolic });
    }
    await expect(chmodCalculator.run("999", {})).rejects.toThrow(OperationError);
  });

  it("converts INI and .env files both ways", async () => {
    const ini = "; note\nexport NAME=\"rohan\"\nURL=http://a/?b=c\n\n[db]\nport = 5432\n";
    expect(await json(iniJson, ini)).toEqual({ NAME: "rohan", URL: "http://a/?b=c", db: { port: "5432" } });
    expect(await iniJson.run('{"a":1,"db":{"host":"x"}}', { direction: "json-ini" })).toBe("a=1\n\n[db]\nhost=x\n");
    expect(await iniJson.run("__proto__=1", { direction: "ini-json" })).toContain('"__proto__": "1"');
  });

  it("splits URLs and lists HAR requests", async () => {
    expect(await json(urlParse, "https://a.fr:8080/x?q=%C3%A9&q=2#end")).toEqual({
      protocol: "https", host: "a.fr", port: "8080", path: "/x", parameters: [{ name: "q", value: "é" }, { name: "q", value: "2" }], fragment: "end",
    });
    const har = { log: { entries: [{ startedDateTime: "t", time: 12.6, request: { method: "GET", url: "https://a/" }, response: { status: 200, content: { mimeType: "text/html", size: 5 } } }] } };
    expect(parseCsv(await harCsv.run(JSON.stringify(har), {}))[1]).toEqual(["t", "GET", "200", "https://a/", "text/html", "5", "13"]);
    await expect(harCsv.run("{}", {})).rejects.toThrow(/HAR/);
    await expect(harCsv.run("null", {})).rejects.toThrow(/HAR/);
  });

  it("repairs old encodings and line endings", async () => {
    const dos = new File([bytes(0x82, 0x74, 0x82, 0x0d, 0x0a)], "note.txt"); // "été" in code page 850
    expect(await output(textEncoding, dos, { encoding: "cp850", lineEnding: "lf" })).toEqual({ name: "note-utf8.txt", text: "été\n" });
    const windows = new File([bytes(0x80, 0x20, 0xe9)], "a.csv");
    expect((await output(textEncoding, windows)).text).toBe("€ é");
    const utf16 = new File([bytes(0xff, 0xfe, 0xe9, 0x00)], "a.txt");
    expect((await output(textEncoding, utf16)).text).toBe("é");
  });

  it("dumps bytes like xxd", async () => {
    const file = new File(["0123456789abcdefXYZ"], "a.bin");
    expect((await output(hexDump, file, { offset: 16 })).text).toBe(`00000010  ${"58 59 5a".padEnd(47)}  XYZ\n`);
    await expect(output(hexDump, file, { offset: 99 })).rejects.toThrow(OperationError);
  });
});

describe("contacts and calendars", () => {
  it("reads vCards, those of old phones included", async () => {
    const cards = [
      "BEGIN:VCARD", "VERSION:2.1", "N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Dupr=C3=A9;Zo=C3=", "=A9", "TEL;CELL:0601020304", "END:VCARD",
      "BEGIN:VCARD", "VERSION:3.0", "FN:Rohan K", "item1.TEL;TYPE=CELL:+33 1", "TEL:+33 2", "ADR;TYPE=HOME:;;1 rue X;Morioh;;;JP", "NOTE:a\\,b\\nlong", "  line", "END:VCARD",
    ].join("\r\n");
    const { text } = await output(contactsCsv, new File([cards], "c.vcf"));
    const [, first, second] = parseCsv(text.replace("\uFEFF", ""));
    expect(first!.slice(0, 3)).toEqual(["Zoé Dupré", "Zoé", "Dupré"]);
    expect(first![5]).toBe("0601020304");
    expect([second![0], second![5], second![7], second![10]]).toEqual(["Rohan K", "+33 1 | +33 2", "1 rue X, Morioh, JP", "a,b\nlong line"]);
  });

  it("reads events and ignores their alarms", async () => {
    const ics = "BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:Réunion\nDTSTART;TZID=Europe/Paris:20240131T090000\nDTEND:20240131T100000Z\nBEGIN:VALARM\nDESCRIPTION:bip\nEND:VALARM\nEND:VEVENT\nEND:VCALENDAR";
    const { text } = await output(contactsCsv, new File([ics], "a.ics"));
    expect(parseCsv(text.replace("\uFEFF", ""))[1]).toEqual(["Réunion", "2024-01-31 09:00:00", "2024-01-31 10:00:00Z", "Europe/Paris", "", "", "", ""]);
  });
});

describe("signature without a certificate file", () => {
  it("makes a readable certificate in the user's name", async () => {
    const identity = await createIdentity("Zoé Dupré");
    const der = Buffer.from(identity.certificates[0]!).toString("base64");
    const [certificate] = JSON.parse(await certificateDecode.run(`-----BEGIN CERTIFICATE-----\n${der}\n-----END CERTIFICATE-----`, {})) as Record<string, unknown>[];
    expect(certificate).toMatchObject({ subject: "CN=Zoé Dupré", selfSigned: true, publicKey: "ECDSA", status: "in its validity period" });
    expect(identity.privateKey.extractable).toBe(false);
  });

  it("asks for a name, or for the file, but never both", async () => {
    const pdf = new File(["%PDF-1.7"], "a.pdf");
    const options = defaultOptions(pdfSign);
    expect(await checkJob(pdfSign, [pdf], options)).toMatch(/nom/);
    expect(await checkJob(pdfSign, [pdf], { ...options, name: "Zoé" })).toBeUndefined();
    expect(await checkJob(pdfSign, [pdf], { ...options, identity: "p12" })).toMatch(/certificat/);
    const certificate = new File([readFileSync("test/fixtures/ec-test.p12")], "me.p12");
    expect(await checkJob(pdfSign, [pdf], { ...options, identity: "p12", certificate })).toBeUndefined();
  });
});

describe("older formats", () => {
  it("recognises them from their content", () => {
    const cases: [Uint8Array, string, string][] = [
      [bytes(0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66), "a.wmv", "wmv"], [bytes(0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66), "a.wma", "wma"],
      [ascii("FLV\x01"), "a", "flv"], [bytes(0, 0, 1, 0xba, 0x44), "MOVIE.VOB", "mpg"], [ascii("#!AMR\n"), "a", "amr"],
      [ascii("FORM\0\0\0\0AIFF"), "a.aif", "aiff"], [ascii("8BPS\0\x01"), "a", "psd"], [ascii("\0\0\0\x18ftyp3gp4"), "a", "3gp"],
      [bytes(0xff, 0xfd, 0x90, 0), "a.mp2", "mp2"], [bytes(0xff, 0xfb, 0x90, 0), "a.mp3", "mp3"], [ascii("MSCF\0"), "a", "cab"],
      [bytes(0xd0, 0xcf, 0x11, 0xe0), "a.wps", "wps"], [bytes(0, 1, 2, 3), "a.tga", "tga"], [ascii("P1 is a name"), "notes.txt", "txt"],
    ];
    for (const [content, name, format] of cases) expect(detectBytes(content, name).format, name).toBe(format);
    const stream = new Uint8Array(512);
    for (const offset of [4, 196, 388]) stream[offset] = 0x47;
    expect(detectBytes(stream, "00001.MTS").format).toBe("ts");
  });

  it("is accepted by the server under every spelling the website accepts", () => {
    const serverTools = OPERATIONS.filter((operation) => operation.kind === "file" && operation.runtime === "server");
    for (const engine of ENGINES) {
      const operation = getOperation(engine.id) as FileOperation;
      const spellings = [...operation.inputs, ...Object.keys(ALIASES).filter((extension) => operation.inputs.includes(ALIASES[extension]!))];
      expect([...engine.inputs].sort(), engine.id).toEqual(spellings.sort());
    }
    expect(serverTools.map((operation) => operation.id).sort()).toEqual(ENGINES.map((engine) => engine.id).sort());
  });
});
