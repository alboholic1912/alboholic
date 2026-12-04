// Builds src/lib/analytics/datacenter-ranges.json: the IP ranges of the cloud and hosting
// networks whose visits are marked as bots (see src/lib/analytics/datacenter.ts). Readers
// browse from home and mobile networks; a "visit" from a data centre is a crawler, a link
// scanner or an uptime check.
//
// The source is iptoasn.com's free table of which network owns each IP address (public
// domain, about 11 MB). Networks change slowly; run this about once a month, from the
// project root:
//
//   node scripts/update-datacenter-ranges.mjs                 (downloads the table)
//   node scripts/update-datacenter-ranges.mjs table.tsv.gz    (uses a copy you already have)
//
// Then commit the JSON file. Nothing is looked up online while the site runs.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { ipToHex } from "../src/lib/analytics/ip.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(ROOT, "src/lib/analytics/datacenter-ranges.json");
const SOURCE_URL = "https://iptoasn.com/data/ip2asn-combined.tsv.gz";

/**
 * The networks (autonomous system numbers) to leave out. Only ones that rent out servers or
 * run crawlers: the same companies' home internet, mobile, Wi-Fi and satellite networks are
 * left alone, because real readers use those.
 */
const NETWORKS = {
  "Amazon Web Services": [16509, 14618, 8987, 214101],
  "Google Cloud and crawlers": [15169, 396982, 19527],
  "Microsoft Azure": [8075],
  Meta: [32934],
  DigitalOcean: [14061, 393406, 46652],
  Hetzner: [24940, 213230],
  OVHcloud: [16276],
  "Oracle Cloud": [31898],
};

const wanted = new Map(Object.entries(NETWORKS).flatMap(([name, asns]) => asns.map((asn) => [asn, name])));

async function readTable() {
  const file = process.argv[2];
  if (file) return gunzipSync(readFileSync(resolve(file))).toString("utf8");
  const response = await fetch(SOURCE_URL);
  if (!response.ok) throw new Error(`Download failed: ${response.status} ${response.statusText}`);
  return gunzipSync(Buffer.from(await response.arrayBuffer())).toString("utf8");
}

/** Sorts ranges and joins the ones that touch or overlap, so a binary search can find any address. */
function merge(ranges) {
  ranges.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const merged = [];
  for (const [start, end] of ranges) {
    const last = merged[merged.length - 1];
    if (last && BigInt(`0x${start}`) <= BigInt(`0x${last[1]}`) + 1n) {
      if (end > last[1]) last[1] = end;
    } else {
      merged.push([start, end]);
    }
  }
  return merged;
}

const table = await readTable();
const ranges = { 4: [], 6: [] };
const counts = Object.fromEntries(Object.keys(NETWORKS).map((name) => [name, 0]));

for (const line of table.split("\n")) {
  const [first, last, asnText] = line.split("\t");
  const name = wanted.get(Number(asnText));
  if (!name) continue;
  const start = ipToHex(first);
  const end = ipToHex(last);
  if (!start || !end || start.version !== end.version) continue;
  ranges[start.version].push([start.hex, end.hex]);
  counts[name] += 1;
}

const v4 = merge(ranges[4]);
const v6 = merge(ranges[6]);
if (v4.length === 0) throw new Error("No ranges found: is this the right file?");

// One range per line keeps the file readable and its changes reviewable.
const list = (pairs) => pairs.map(([start, end]) => `    "${start}", "${end}"`).join(",\n");
const json = `{
  "about": ${JSON.stringify({
    source: "iptoasn.com ip2asn-combined (public domain)",
    generated: new Date().toISOString().slice(0, 10),
    networks: NETWORKS,
    rangesPerNetwork: counts,
  })},
  "v4": [
${list(v4)}
  ],
  "v6": [
${list(v6)}
  ]
}
`;

writeFileSync(OUT, json);
console.log(`Wrote ${v4.length} IPv4 and ${v6.length} IPv6 ranges to ${OUT}`);
