/**
 * IP addresses as fixed-length hexadecimal text: 8 digits for IPv4, 32 for IPv6. Ranges can
 * then be sorted and searched as plain strings. Shared with scripts/update-datacenter-ranges.mjs,
 * so it imports nothing.
 */

export interface HexAddress {
  version: 4 | 6;
  hex: string;
}

function ipv4(value: string): string | null {
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  let hex = "";
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const byte = Number(part);
    if (byte > 255) return null;
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

function ipv6(value: string): string | null {
  let address = value;

  // An IPv4 address written at the end, as in ::ffff:1.2.3.4
  const lastColon = address.lastIndexOf(":");
  if (address.slice(lastColon + 1).includes(".")) {
    const v4 = ipv4(address.slice(lastColon + 1));
    if (!v4) return null;
    address = `${address.slice(0, lastColon + 1)}${v4.slice(0, 4)}:${v4.slice(4)}`;
  }

  const halves = address.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;

  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  if (groups.some((group) => !/^[0-9a-f]{1,4}$/i.test(group))) return null;
  return groups.map((group) => group.toLowerCase().padStart(4, "0")).join("");
}

/** Null for anything that isn't a valid address. IPv4 written as IPv6 (::ffff:1.2.3.4) counts as IPv4. */
export function ipToHex(ip: string): HexAddress | null {
  const value = ip.trim().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  if (!value) return null;

  if (!value.includes(":")) {
    const hex = ipv4(value);
    return hex ? { version: 4, hex } : null;
  }

  const hex = ipv6(value);
  if (!hex) return null;
  if (hex.startsWith("00000000000000000000ffff")) return { version: 4, hex: hex.slice(24) };
  return { version: 6, hex };
}
