import { describe, expect, it } from "vitest";
import { isBot } from "@/lib/analytics/classify";
import { botReason, isDatacenterIp } from "@/lib/analytics/datacenter";
import { ipToHex } from "@/lib/analytics/ip";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const WINDOWS_CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

describe("isBot (user agent)", () => {
  it.each([
    ["facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)"],
    ["meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)"],
    ["Facebot"],
    ["WhatsApp/2.24.1.6 A"],
    ["TelegramBot (like TwitterBot)"],
    ["Twitterbot/1.0"],
    ["LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)"],
    ["Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)"],
    ["Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"],
    ["Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)"],
    ["Mozilla/5.0 (compatible; Yahoo! Slurp; http://help.yahoo.com/help/us/ysearch/slurp)"],
    ["Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)"],
    ["Mozilla/5.0 (compatible; Embedly/0.2; +http://support.embed.ly/)"],
    ["Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36"],
    ["Mozilla/5.0 (Unknown; Linux x86_64) AppleWebKit/538.1 (KHTML, like Gecko) PhantomJS/2.1.1 Safari/538.1"],
    ["python-requests/2.32.3"],
    ["curl/8.7.1"],
    ["Wget/1.21.4"],
    ["Go-http-client/2.0"],
    ["axios/1.7.7"],
    ["node-fetch/1.0 (+https://github.com/bitinn/node-fetch)"],
    ["Java/17.0.2"],
    ["okhttp/4.12.0"],
    ["Mozilla/5.0+(compatible; UptimeRobot/2.0; http://www.uptimerobot.com/)"],
    ["Pingdom.com_bot_version_1.4_(http://www.pingdom.com/)"],
    ["Site24x7 monitor"],
    ["Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 Chrome-Lighthouse"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) Puppeteer"],
    ["Mozilla/5.0 Playwright/1.48"],
    ["Selenium WebDriver"],
    ["Mozilla/5.0 (compatible; vercel-screenshot/1.0)"],
  ])("flags %s", (ua) => {
    expect(isBot(ua)).toBe(true);
  });

  it("flags an empty or missing user agent", () => {
    expect(isBot("")).toBe(true);
    expect(isBot("   ")).toBe(true);
    expect(isBot(null)).toBe(true);
    expect(isBot(undefined)).toBe(true);
  });

  it.each([
    ["iPhone Safari", IPHONE],
    ["Android Chrome", ANDROID],
    ["Windows Chrome", WINDOWS_CHROME],
    ["Mac Safari", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15"],
    ["Linux Firefox", "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0"],
    ["Instagram app", `${IPHONE} Instagram 356.0.0.33.94 (iPhone15,3; iOS 18_1; en_US; en; scale=3.00; 1290x2796)`],
    ["Facebook app", `${IPHONE} [FBAN/FBIOS;FBAV/489.0.0.38.107;FBBV/123;FBDV/iPhone15,3;FBMD/iPhone;FBSN/iOS;FBSV/18.1]`],
    ["Samsung Internet", "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36"],
  ])("lets %s through", (_name, ua) => {
    expect(isBot(ua)).toBe(false);
  });
});

describe("ipToHex", () => {
  it("reads IPv4, IPv6 and IPv4 written as IPv6", () => {
    expect(ipToHex("31.13.24.1")).toEqual({ version: 4, hex: "1f0d1801" });
    expect(ipToHex("::ffff:31.13.24.1")).toEqual({ version: 4, hex: "1f0d1801" });
    expect(ipToHex("::ffff:1f0d:1801")).toEqual({ version: 4, hex: "1f0d1801" });
    expect(ipToHex("2a03:2880::1")).toEqual({ version: 6, hex: "2a032880000000000000000000000001" });
    expect(ipToHex("[2a03:2880::1]")).toEqual({ version: 6, hex: "2a032880000000000000000000000001" });
  });

  it("rejects anything else", () => {
    for (const bad of ["", "unknown", "256.1.1.1", "1.2.3", "1:2:3", "1::2::3", "2a03:2880::1::", "12345::1"]) {
      expect(ipToHex(bad)).toBeNull();
    }
  });
});

describe("isDatacenterIp", () => {
  it.each([
    ["Meta (link scanners)", "31.13.24.1"],
    ["Meta, IPv6", "2a03:2880:f005::1"],
    ["Meta, IPv4 written as IPv6", "::ffff:31.13.24.1"],
    ["Amazon (Ashburn)", "3.80.0.1"],
    ["Google crawler", "66.249.66.1"],
  ])("flags %s", (_name, ip) => {
    expect(isDatacenterIp(ip)).toBe(true);
  });

  it.each([
    ["Cloudflare DNS (not a listed network)", "1.1.1.1"],
    ["a private address", "192.168.1.20"],
    ["garbage", "not-an-ip"],
    ["nothing", ""],
  ])("lets %s through", (_name, ip) => {
    expect(isDatacenterIp(ip)).toBe(false);
  });
});

describe("botReason", () => {
  it("checks the user agent first, then the network", () => {
    expect(botReason("facebookexternalhit/1.1", "31.13.24.1")).toBe("ua");
    expect(botReason(IPHONE, "31.13.24.1")).toBe("datacenter");
    expect(botReason(WINDOWS_CHROME, "3.80.0.1")).toBe("datacenter");
    expect(botReason("", "1.1.1.1")).toBe("ua");
    expect(botReason(IPHONE, "1.1.1.1")).toBeNull();
    expect(botReason(IPHONE, "")).toBeNull();
  });
});
