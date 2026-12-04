import { isBot } from "./classify";
import ranges from "./datacenter-ranges.json";
import { ipToHex } from "./ip";

/**
 * Whether an IP address belongs to a cloud or hosting network (Amazon, Google Cloud, Azure, Meta,
 * DigitalOcean, Hetzner, OVH, Oracle). Readers browse from home and mobile networks, so a page
 * view from one of these is a crawler, a link scanner or a monitor, even when it claims to be a
 * phone. The ranges are built by scripts/update-datacenter-ranges.mjs and looked up here, in
 * memory: the address is never sent anywhere or stored.
 */

/** `pairs` holds start, end, start, end... sorted and not overlapping. */
function within(pairs: readonly string[], hex: string): boolean {
  let low = 0;
  let high = pairs.length / 2 - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (hex < pairs[mid * 2]) high = mid - 1;
    else if (hex > pairs[mid * 2 + 1]) low = mid + 1;
    else return true;
  }
  return false;
}

export function isDatacenterIp(ip: string): boolean {
  const address = ipToHex(ip);
  if (!address) return false;
  return within(address.version === 4 ? ranges.v4 : ranges.v6, address.hex);
}

/** Why a page view is a bot's, or null if it may be a person's (still to be confirmed by the page). */
export function botReason(userAgent: string | null | undefined, ip: string | null | undefined): "ua" | "datacenter" | null {
  if (isBot(userAgent)) return "ua";
  if (ip && isDatacenterIp(ip)) return "datacenter";
  return null;
}
