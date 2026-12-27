/*
 * PhishinGAN local scoring engine.
 *
 * Reproduces the Python TF-IDF + logistic-regression pipeline in plain
 * JavaScript. No network calls, no API keys, no tokens.
 *
 * Load with:
 *   <script src="lib/phishingan.js"></script>
 *   await PhishinGAN.loadModel("model/model.json");
 */
(function (root) {
  "use strict";

  const VERSION = 1;
  let MODEL = null;

  const TLD_PATTERN =
    "com|net|org|io|co|ai|app|dev|info|biz|online|site|website|shop|store|" +
    "xyz|top|club|live|icu|vip|work|link|click|support|help|finance|bank|" +
    "secure|account|update|verify|zip|mov|cam|rest|fit|buzz|monster|quest|" +
    "sbs|cfd|lgbt|gq|tk|ml|cf|ga|gov|edu|mil|int|us|uk|in|au|ca|de|fr|es|" +
    "it|nl|ru|cn|jp|br|za|ae|sg|hk|tw|kr|pl|ch|se|no|fi|dk|be|at|pt|cz|hu|" +
    "ro|gr|tr|ua|il|nz|mx|ar|cl|id|th|ph|vn|my|pk|bd|sa|eg|ng|ke|pro|tech|" +
    "cloud|space|fun|pw|cc|ws|bz|su|to|me|tv|ly|gl|st|sh|im|fm|login|auth|" +
    "pay|wallet|example|test|invalid";

  const URL_RE = new RegExp(
    "(?:" +
      "https?:\\/\\/[^\\s<>\"')\\]]+" +
      "|www\\.[^\\s<>\"')\\]]+" +
      "|(?<![\\w@.-])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(?:" +
      TLD_PATTERN +
      ")(?:\\/[^\\s<>\"')\\]]*)?)" ,
    "gi"
  );

  const TRAILING = /[.,;:!?)\]}'"]+$/;
  const EMAIL_HOSTS = [
    "mail.google.com",
    "outlook.live.com",
    "outlook.office.com",
    "mail.yahoo.com",
    "mail.proton.me",
    "mail.zoho.com",
  ];
  const FEATURE_LABELS = {};
  const MULTI_LABEL_SUFFIXES = new Set([
    "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk", "net.uk",
    "co.in", "net.in", "org.in", "gov.in", "ac.in", "gen.in",
    "co.jp", "ne.jp", "or.jp", "ac.jp", "go.jp",
    "com.au", "net.au", "org.au", "edu.au", "gov.au",
    "com.br", "org.br", "net.br", "gov.br",
    "com.mx", "org.mx", "net.mx",
    "com.sg", "org.sg", "net.sg",
    "com.hk", "org.hk", "net.hk",
    "com.tw", "org.tw", "net.tw",
    "co.za", "org.za", "net.za",
    "co.nz", "org.nz", "net.nz",
    "co.kr", "or.kr", "ne.kr",
    "com.tr", "org.tr", "net.tr",
    "com.ar", "org.ar", "net.ar",
    "com.cn", "net.cn", "org.cn",
    "com.my", "org.my", "net.my",
    "co.id", "or.id", "web.id",
    "co.th", "in.th", "or.th",
    "com.ph", "org.ph", "net.ph",
    "com.vn", "org.vn", "net.vn",
    "com.pk", "org.pk", "net.pk",
    "com.sa", "org.sa", "net.sa",
    "com.eg", "org.eg", "net.eg",
    "co.il", "org.il", "net.il",
    "co.io", "com.de", "com.ua", "com.pl", "co.ke", "co.tz", "com.ng",
  ]);

  /* ------------------------------------------------------------------ */
  /* small utilities                                                     */
  /* ------------------------------------------------------------------ */

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function stripAccents(value) {
    return String(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }

  function preprocess(value) {
    return stripAccents(String(value == null ? "" : value).toLowerCase());
  }

  function sigmoid(value) {
    if (value >= 0) {
      const z = Math.exp(-value);
      return 1 / (1 + z);
    }
    const z = Math.exp(value);
    return z / (1 + z);
  }

  function countOccurrences(haystack, needle) {
    if (!needle) return 0;
    return haystack.split(needle).length - 1;
  }

  function countTermHits(lower, terms) {
    let total = 0;
    for (const term of terms || []) {
      if (term.includes(" ")) {
        total += countOccurrences(lower, term);
      } else {
        const matches = lower.match(
          new RegExp("\\b" + escapeRegExp(term) + "\\b", "g")
        );
        total += matches ? matches.length : 0;
      }
    }
    return total;
  }

  function splitSentences(text) {
    const value = String(text || "");
    const parts = value
      .split(/(?<=[.!?])\s+|\n{2,}/)
      .map((part) => part.trim())
      .filter((part) => part.length > 3);
    if (parts.length) return parts;
    return value.trim() ? [value.trim()] : [];
  }

  function shannonEntropy(value) {
    if (!value) return 0;
    const counts = new Map();
    for (const char of value) counts.set(char, (counts.get(char) || 0) + 1);
    let entropy = 0;
    for (const count of counts.values()) {
      const p = count / value.length;
      entropy -= p * Math.log2(p);
    }
    return entropy;
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > 2) return 3;
    let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i += 1) {
      const current = [i];
      for (let j = 1; j <= b.length; j += 1) {
        const insert = current[j - 1] + 1;
        const del = previous[j] + 1;
        const replace = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
        current.push(Math.min(insert, del, replace));
      }
      previous = current;
    }
    return previous[b.length];
  }

  function isCanonicalLoopbackHost(host) {
    const value = String(host || "").toLowerCase().replace(/^\[|\]$/g, "");
    return value === "localhost" || value === "127.0.0.1" || value === "::1";
  }

  function isObfuscatedIpHost(rawHost) {
    const value = String(rawHost || "").toLowerCase().replace(/^\[|\]$/g, "").trim();
    if (!value) return false;
    // Integer decimal (e.g. 2130706433) or octal integer (e.g. 017700000001)
    if (/^\d{6,12}$/.test(value) && Number(value) <= 4294967295) return true;
    if (/^0[0-7]{6,11}$/.test(value)) return true;
    // Integer hex (e.g. 0x7f000001)
    if (/^0x[0-9a-f]{1,8}$/i.test(value)) return true;
    const parts = value.split(".");
    if (parts.length >= 2 && parts.length <= 4) {
      const allNumeric = parts.every((p) => /^(?:0x[0-9a-f]+|\d+)$/i.test(p));
      if (allNumeric) {
        // Shortened 2- or 3-part dotted IPv4 (e.g. 127.1, 10.0.1)
        if (parts.length < 4) return true;
        // Mixed hex octets (e.g. 0x7f.0.0.1) or leading-zero octal octets (e.g. 0177.0.0.1)
        if (parts.some((p) => /^0x/i.test(p) || /^0\d+$/.test(p))) return true;
      }
    }
    return false;
  }

  function isPrivateLanIp(host) {
    const value = String(host || "").replace(/^\[|\]$/g, "");
    if (value === "localhost" || value === "127.0.0.1" || value === "::1") return true;
    const m = value.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) return false;
    const a = Number(m[1]);
    const b = Number(m[2]);
    return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
  }

  function isIpHost(host) {
    if (!host) return false;
    const value = host.replace(/^\[|\]$/g, "");
    if (value.includes(":")) return true;
    // Obfuscated decimal integer IP (e.g. http://2130706433/login)
    if (/^\d{8,10}$/.test(value) && Number(value) <= 4294967295) return true;
    // Obfuscated hex IP (e.g. http://0x7f000001/login)
    if (/^0x[0-9a-f]{6,8}$/i.test(value)) return true;
    const parts = value.split(".");
    return (
      parts.length === 4 &&
      parts.every((part) => /^(?:0x[0-9a-f]{1,2}|\d{1,3})$/i.test(part) && Number(part) <= 255)
    );
  }

  function registrableBase(host) {
    const labels = String(host || "").toLowerCase().split(".").filter(Boolean);
    if (labels.length < 2) return labels[0] || "";
    if (
      labels.length >= 3 &&
      MULTI_LABEL_SUFFIXES.has(labels.slice(-2).join("."))
    ) {
      return labels[labels.length - 3];
    }
    return labels[labels.length - 2];
  }

  function ownsBrand(host, brand) {
    const map = (MODEL && MODEL.url && MODEL.url.brand_domains) || {};
    const domains = map[brand] || [brand + ".com"];
    if (domains.some((domain) => host === domain || host.endsWith("." + domain))) {
      return true;
    }
    // Country sites such as google.co.in and paypal.de.
    return registrableBase(host) === brand;
  }

  function safePercentDecode(value, maxDepth) {
    const limit = maxDepth == null ? 2 : maxDepth;
    let current = String(value == null ? "" : value);
    for (let i = 0; i < limit; i += 1) {
      if (!/%[0-9a-f]{2}/i.test(current)) break;
      try {
        const decoded = decodeURIComponent(current);
        if (decoded === current) break;
        current = decoded;
      } catch {
        break;
      }
    }
    return current;
  }

  const UNICODE_CONFUSABLES = {
    "\u0430": "a", "\u0435": "e", "\u043e": "o", "\u0440": "p",
    "\u0441": "c", "\u0443": "y", "\u0445": "x", "\u0456": "i",
    "\u0455": "s", "\u04bb": "h", "\u03b1": "a", "\u03b5": "e",
    "\u03bf": "o", "\u03c1": "p", "\u03b9": "i", "\u03ba": "k",
    "\u03bd": "v", "\u03c4": "t",
  };

  function normalizeConfusables(value) {
    let s = String(value || "").toLowerCase();
    let out = "";
    for (const ch of s) {
      out += UNICODE_CONFUSABLES[ch] || ch;
    }
    return out
      .replace(/0/g, "o")
      .replace(/1/g, "l")
      .replace(/3/g, "e")
      .replace(/4/g, "a")
      .replace(/5/g, "s")
      .replace(/rn/g, "m")
      .replace(/vv/g, "w");
  }

  function brandImpersonation(host, brands) {
    const cleanHost = String(host || "").toLowerCase();
    const labels = cleanHost.split(".").filter(Boolean);
    if (labels.length < 2) return null;
    const regDom = registrableDomain(cleanHost);
    const base = registrableBase(cleanHost);

    // Collect tokens from the registrable eTLD+1 base and its hyphen-separated parts.
    const baseTokens = new Set([base]);
    for (const part of base.split("-")) {
      if (part.length >= 4) baseTokens.add(part);
    }

    const subdomainLabels = labels.slice(0, Math.max(0, labels.length - regDom.split(".").length));

    for (const brand of brands || []) {
      if (ownsBrand(cleanHost, brand)) continue;
      const normBrand = normalizeConfusables(brand);

      // 1. Check eTLD+1 base and its hyphen tokens strictly.
      if (base.includes(brand) || normalizeConfusables(base).includes(normBrand)) return brand;
      for (const token of baseTokens) {
        const normToken = normalizeConfusables(token);
        if (normToken === normBrand) return brand;
        if (
          token.length >= 4 &&
          brand.length >= 4 &&
          Math.abs(token.length - brand.length) <= 2 &&
          levenshtein(normToken, normBrand) <= (brand.length >= 6 ? 2 : 1)
        ) {
          return brand;
        }
      }

      // 2. Parent-agnostic subdomain checks:
      //    - Brand + TLD placed inside subdomain (e.g. brand.com.unrelated-host)
      //    - Hyphenated subdomain containing brand or confusable brand
      //    - Exact, confusable, or close-typo brand label under a non-owning parent domain
      const hasBrandTldInSub = new RegExp(`(?:^|\\.)[a-z0-9-]*${escapeRegExp(brand)}[a-z0-9-]*\\.(?:com|net|org|in|co)\\.`, "i").test(cleanHost);
      if (hasBrandTldInSub) return brand;

      for (const sub of subdomainLabels) {
        if (sub.startsWith("xn--")) continue;
        const normSub = normalizeConfusables(sub);
        if (sub.includes("-")) {
          for (const part of sub.split("-")) {
            if (part.length < 3) continue;
            const normPart = normalizeConfusables(part);
            if (normPart === normBrand || part === brand) return brand;
            if (
              part.length >= 4 &&
              brand.length >= 4 &&
              Math.abs(part.length - brand.length) <= 2 &&
              levenshtein(normPart, normBrand) <= 1
            ) {
              return brand;
            }
          }
          continue;
        }
        if (normSub === normBrand) return brand;
        if (
          sub.length >= 4 &&
          brand.length >= 4 &&
          Math.abs(sub.length - brand.length) <= 2 &&
          levenshtein(normSub, normBrand) <= 1
        ) {
          return brand;
        }
      }
    }
    return null;
  }

  const TRUSTED_EXTRA_DOMAINS = new Set([
    "github.com",
    "gitlab.com",
    "bitbucket.org",
    "slack.com",
    "notion.so",
    "atlassian.com",
    "atlassian.net",
    "stripe.com",
    "zoom.us",
    "cloudflare.com",
    "vercel.com",
    "netlify.com",
  ]);

  function isTrustedUrlHost(host, brands) {
    const clean = String(host || "").toLowerCase().replace(/^www\./, "");
    if (!clean) return false;
    const reg = registrableDomain(clean);
    if (TRUSTED_EXTRA_DOMAINS.has(reg)) return true;
    for (const brand of brands || []) {
      if (ownsBrand(clean, brand)) return true;
    }
    return false;
  }

  function registrableDomain(host) {
    const labels = String(host || "").toLowerCase().split(".").filter(Boolean);
    if (labels.length <= 2) return labels.join(".");
    if (MULTI_LABEL_SUFFIXES.has(labels.slice(-2).join("."))) {
      return labels.slice(-3).join(".");
    }
    return labels.slice(-2).join(".");
  }

  /* ------------------------------------------------------------------ */
  /* URL extraction and scoring                                          */
  /* ------------------------------------------------------------------ */

  function extractUrls(text, limit) {
    const max = limit || 20;
    const seen = new Set();
    const urls = [];
    if (!text) return urls;
    URL_RE.lastIndex = 0;
    let match;
    while ((match = URL_RE.exec(text)) !== null) {
      const url = match[0].replace(TRAILING, "");
      if (url.length < 4) continue;
      const key = url.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      urls.push(url);
      if (urls.length >= max) break;
    }
    return urls;
  }

  const REDIRECT_PARAMS = new Set([
    "redirect", "redirect_uri", "redirect_url", "next", "return", "return_to",
    "returnurl", "url", "target", "continue", "goto", "dest", "destination",
    "redir", "to", "out",
  ]);
  const SHORTENER_NAMES = ["tinyurl", "bitly", "cuttly", "shorturl", "rebrandly", "owly"];
  const NON_HOST_SCHEME_RE = /^(javascript|vbscript|data|file|ftp|blob|mailto|tel|about|chrome|edge|view-source|ws|wss|chrome-extension|moz-extension):/i;
  const EXEC_EXT_RE = /\.(?:exe|scr|msi|bat|cmd|ps1|vbs|vbe|js|jse|wsf|hta|jar|dll|com|pif)$/i;
  const URL_CACHE = new Map();
  const URL_CACHE_MAX = 256;
  const MAX_PAGE_LINKS = 120;

  function cacheUrlResult(key, val) {
    if (URL_CACHE.size >= URL_CACHE_MAX) {
      const oldest = URL_CACHE.keys().next().value;
      if (oldest !== undefined) URL_CACHE.delete(oldest);
    }
    URL_CACHE.set(key, val);
    return val;
  }

  function emptyUrlFeatures(len, extra) {
    return Object.assign(
      {
        length: len,
        host_length: 0,
        entropy: 0,
        subdomains: 0,
        hyphens: 0,
        is_ip: 0,
        is_punycode: 0,
        is_shortener: 0,
        is_suspicious_tld: 0,
        has_brand: 0,
        is_http: 0,
        has_at: 0,
      },
      extra || {}
    );
  }

  function analyzeUrl(raw, config, _depth) {
    const depth = _depth || 0;
    const useCache = depth === 0 && !config;
    const url = String(raw || "").trim().replace(TRAILING, "");
    if (useCache && URL_CACHE.has(url)) return URL_CACHE.get(url);

    const cfg = config || (MODEL && MODEL.url) || {};
    const shorteners = new Set(cfg.shorteners || []);
    const suspiciousTlds = new Set(cfg.suspicious_tlds || []);
    const brands = cfg.brands || [];

    if (!url) {
      return {
        url: "",
        defanged: "",
        host: "",
        tld: "",
        points: 0,
        flags: [],
        scheme_category: "invalid",
        valid: false,
        features: emptyUrlFeatures(0),
      };
    }

    // Explicit non-HTTP/HTTPS URI scheme classification (AUDIT-03, AUDIT-11 / M03).
    const schemeMatch = url.match(NON_HOST_SCHEME_RE);
    if (schemeMatch) {
      const rawScheme = schemeMatch[1].toLowerCase();
      const flags = [];
      let schemeCategory = "unsupported";
      let host = "";
      if (rawScheme === "javascript" || rawScheme === "vbscript") {
        schemeCategory = "dangerous";
        flags.push({
          code: "unsafe_scheme",
          label: "Link uses a dangerous executable URI scheme (" + rawScheme + ":)",
          points: 4,
        });
      } else if (rawScheme === "data") {
        if (/^data:(?:text\/html|application\/xhtml\+xml|image\/svg\+xml)/i.test(url)) {
          schemeCategory = "dangerous";
          flags.push({
            code: "unsafe_scheme",
            label: "Link uses a dangerous data: document URI",
            points: 3.5,
          });
        }
      } else if (rawScheme === "file") {
        flags.push({
          code: "local_file_scheme",
          label: "Link targets a local file path (file:)",
          points: 1,
        });
      } else if (rawScheme === "ftp") {
        let ftpPath = "";
        try {
          const fp = new URL(url);
          host = fp.hostname.toLowerCase();
          ftpPath = safePercentDecode(fp.pathname, 2).toLowerCase();
        } catch {
          ftpPath = safePercentDecode(url.split(/[?#]/)[0], 2).toLowerCase();
        }
        if (EXEC_EXT_RE.test(ftpPath)) {
          schemeCategory = "dangerous";
          flags.push({
            code: "ftp_executable",
            label: "FTP link points to a potentially dangerous executable download",
            points: 3.5,
          });
        }
      }
      const pts = Math.min(8, flags.reduce((s, f) => s + f.points, 0));
      const res = {
        url,
        defanged: defang(url),
        host,
        tld: host ? (host.split(".").pop() || "") : "",
        points: Math.round(pts * 100) / 100,
        flags,
        scheme_category: schemeCategory,
        valid: true,
        features: emptyUrlFeatures(url.length, { host_length: host.length }),
      };
      return useCache ? cacheUrlResult(url, res) : res;
    }

    const hasExplicitScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(url);
    const rawAfterScheme = hasExplicitScheme ? url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "") : url;
    const rawAuthority = rawAfterScheme.split(/[/?#]/)[0] || "";
    const rawHostNoUser = rawAuthority.includes("@") ? rawAuthority.split("@").pop() : rawAuthority;
    const rawHost = rawHostNoUser.startsWith("[")
      ? rawHostNoUser.slice(0, rawHostNoUser.indexOf("]") + 1)
      : rawHostNoUser.split(":")[0];

    const candidate = hasExplicitScheme ? url : "http://" + url;
    let parsed = null;
    try {
      parsed = new URL(candidate);
    } catch (error) {
      parsed = null;
    }

    if (!parsed) {
      const res = {
        url,
        defanged: defang(url),
        host: "",
        tld: "",
        points: 0,
        flags: [],
        scheme_category: "invalid",
        valid: false,
        features: emptyUrlFeatures(url.length),
      };
      return useCache ? cacheUrlResult(url, res) : res;
    }

    const host = parsed.hostname.toLowerCase().replace(/^\.+|\.+$/g, "");
    // VULN-009: Keep scheme neutral when input had no explicit scheme.
    const scheme = hasExplicitScheme ? parsed.protocol.replace(":", "").toLowerCase() : "";
    const labels = host.split(".").filter(Boolean);
    const tld = labels.length ? labels[labels.length - 1] : "";
    const isObfuscatedIp = isObfuscatedIpHost(rawHost);
    const isIpv4Mapped = /^\[?::ffff:/i.test(rawHost) || /^\[?::ffff:/i.test(host);
    const isIp = isObfuscatedIp || isIpHost(host);
    const isCanonicalLoopback = !isObfuscatedIp && !isIpv4Mapped && isCanonicalLoopbackHost(host);
    const isLanIp = isIp && !isObfuscatedIp && !isIpv4Mapped && isPrivateLanIp(host);
    const brand = host ? brandImpersonation(host, brands) : null;
    const hyphens = (host.match(/-/g) || []).length;
    const subdomains = Math.max(0, labels.length - 2);
    const entropy = shannonEntropy(host);
    const path = parsed.pathname;
    const decodedPath = safePercentDecode(path, 2).toLowerCase();
    const rawSearch = parsed.search;
    const decodedSearch = safePercentDecode(rawSearch, 2);
    const decodedHash = parsed.hash ? safePercentDecode(parsed.hash.slice(1), 2) : "";
    const port = parsed.port;

    const flags = [];
    const add = (code, label, points) => flags.push({ code, label, points });

    if (isIp && !isLanIp) add("ip_host", "Link uses a raw IP address instead of a domain", 3);
    if (isObfuscatedIp) {
      add("obfuscated_ip", "Link obfuscates an IP address using octal, hex, integer, or shorthand notation", 1.5);
    }
    if (host.includes("xn--")) add("punycode", "Link uses punycode, often used to fake a brand", 3);
    if (shorteners.has(host)) add("shortener", "Link is hidden behind a URL shortener", 2);
    if (suspiciousTlds.has(tld)) add("tld", "Link uses a high-abuse top-level domain (." + tld + ")", 2);
    if (brand) add("brand", "Link imitates the brand “" + brand + "”", 3);
    const authority = rawAuthority;
    const hasUserinfoAt = authority.includes("@");
    if (hasUserinfoAt) add("userinfo", "Link contains an @ trick that hides the real host", 2.5);
    // AUDIT-09 / M02: Canonical non-obfuscated loopback is valid local development.
    if (!isCanonicalLoopback && port && port !== "80" && port !== "443") {
      add("port", "Link uses an unusual port (" + port + ")", 1.5);
    }
    if (!isCanonicalLoopback && scheme === "http") add("plain_http", "Link is unencrypted HTTP", 0.5);
    if (url.length > 75) add("long_url", "Link is unusually long", 1);
    if (host.length > 30) add("long_host", "Link hostname is unusually long", 1);
    if (subdomains >= 3) add("subdomains", "Link stacks many subdomains", 1.5);
    if (hyphens >= 2) add("hyphens", "Link hostname contains several hyphens", 1);
    // VULN-015: Avoid double-counting digits when ip_host already fired.
    if (!isIp && (host.match(/\d/g) || []).length >= 4) {
      add("digits", "Link hostname contains many digits", 1);
    }
    if (path.length > 60) add("long_path", "Link path is unusually long or encoded", 0.5);

    // VULN-006: Percent-encoding, redirect parameters, misleading path brand, shortener lookalike
    let allRedirectsSameOwner = false;
    if (parsed.searchParams && depth < 1) {
      for (const [k, v] of parsed.searchParams.entries()) {
        if (!REDIRECT_PARAMS.has(k.toLowerCase())) continue;
        const decodedVal = safePercentDecode(v, 2);
        if (/^https?:\/\//i.test(decodedVal) || /%[0-9a-f]{2}/i.test(v)) {
          if (/^https?:\/\//i.test(decodedVal)) {
            const inner = analyzeUrl(decodedVal, cfg, depth + 1);
            const innerIsRisky =
              inner.points >= 2 ||
              inner.flags.some((f) => ["brand", "shortener", "ip_host", "punycode"].includes(f.code));
            if (
              !innerIsRisky &&
              inner.host &&
              (registrableDomain(inner.host) === registrableDomain(host) || sameBrandOwner(inner.host, host))
            ) {
              allRedirectsSameOwner = true;
              continue;
            }
            add("redirect_param", "Link contains a redirect parameter (" + k + ")", 2);
            if (innerIsRisky) {
              add("redirect_target_risk", "Redirect target looks suspicious (" + inner.host + ")", 2.5);
            }
          } else {
            add("redirect_param", "Link contains a redirect parameter (" + k + ")", 2);
          }
          break;
        }
      }
    }
    const pctCount = (url.match(/%[0-9a-f]{2}/gi) || []).length;
    if (pctCount >= 3 && !(allRedirectsSameOwner && isTrustedUrlHost(host, brands))) {
      add("encoded_url", "Link hides text or destinations using percent encoding", 2);
    }
    // Misleading brand name inside decoded path combined with auth/verify keywords
    if (
      brands.some((b) => decodedPath.includes("/" + b) || decodedPath.includes(b + ".com")) &&
      /(verify|login|signin|account|security|auth|update|billing)/i.test(decodedPath) &&
      !isTrustedUrlHost(host, brands)
    ) {
      add("path_brand", "Link path mimics a trusted brand during a login/verify flow", 2);
    }
    // AUDIT-04: Fragment-based brand lure (#https://www.paypal.com/ on unrelated host)
    if (decodedHash) {
      const fragUrlMatch = decodedHash.match(/(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)/i);
      if (fragUrlMatch) {
        const fragHost = fragUrlMatch[1].toLowerCase();
        const fragOwned =
          isTrustedUrlHost(fragHost, brands) || brands.some((b) => ownsBrand(fragHost, b));
        if (
          fragOwned &&
          !isTrustedUrlHost(host, brands) &&
          registrableDomain(fragHost) !== registrableDomain(host) &&
          !sameBrandOwner(fragHost, host)
        ) {
          add(
            "fragment_brand_lure",
            "Link fragment mimics “" + fragHost + "” while actual host is “" + host + "”",
            3
          );
        }
      }
    }
    // AUDIT-02: Shortener lookalike subdomain/label including hyphenated tokens (e.g. bitly-verify)
    const nonTldTokens = labels.slice(0, -1).flatMap((lbl) => lbl.split("-"));
    if (!shorteners.has(host) && SHORTENER_NAMES.some((n) => nonTldTokens.includes(n))) {
      add("shortener_lookalike", "Link mimics a URL shortener on an unrelated domain", 2);
    }
    // High-entropy random-looking mixed alphanumeric subdomain label
    const firstLabel = labels[0] || "";
    if (
      !isIp &&
      firstLabel.length >= 8 &&
      /[a-z]/.test(firstLabel) &&
      /\d/.test(firstLabel) &&
      shannonEntropy(firstLabel) >= 3.1 &&
      !firstLabel.includes("-")
    ) {
      add("high_entropy_host", "Link uses a random-looking generated hostname", 2);
    }
    // Credential-lure phrasing in hostname or auth path on an unowned host (parent-agnostic)
    if (
      /(verify[-_.]account|account[-_.]update|session[-_.]expired|security[-_.]alert|login[-_.]verify|update[-_.]account)/i.test(host) ||
      (/(^|\.)(login|signin|auth|verify)\./i.test(host) && /(auth|verify|signin)/i.test(decodedPath) && !isTrustedUrlHost(host, brands))
    ) {
      add("lure_host", "Link hostname uses credential-lure wording", 2.5);
    }
    // Query carrying sensitive email/token combo on non-trusted verify path
    if (/(confirm|verify)/i.test(decodedPath) && /[?&](user|email)=/i.test(decodedSearch) && /[?&](token|session|key)=/i.test(decodedSearch)) {
      add("suspicious_query", "Link embeds email and session token in a verification URL", 1.5);
    }

    const points = Math.min(8, flags.reduce((sum, flag) => sum + flag.points, 0));
    const schemeCategory =
      scheme && scheme !== "http" && scheme !== "https"
        ? "unsupported"
        : isCanonicalLoopback
          ? "local_dev"
          : "allowed";
    const result = {
      url,
      defanged: defang(url),
      host,
      tld,
      points: Math.round(points * 100) / 100,
      flags,
      scheme_category: schemeCategory,
      valid: true,
      features: {
        length: url.length,
        host_length: host.length,
        entropy: Math.round(entropy * 1000) / 1000,
        subdomains,
        hyphens,
        is_ip: isIp ? 1 : 0,
        is_punycode: host.includes("xn--") ? 1 : 0,
        is_shortener: shorteners.has(host) ? 1 : 0,
        is_suspicious_tld: suspiciousTlds.has(tld) ? 1 : 0,
        has_brand: brand ? 1 : 0,
        is_http: scheme === "http" ? 1 : 0,
        has_at: hasUserinfoAt ? 1 : 0,
      },
    };
    return useCache ? cacheUrlResult(url, result) : result;
  }

  function defang(url) {
    return String(url)
      .replace(/https:\/\//gi, "hxxps://")
      .replace(/http:\/\//gi, "hxxp://")
      .replace(/\./g, "[.]")
      .replace(/@/g, "[@]");
  }

  // Mirrors Python analyze_url() so handcrafted URL features stay identical
  // between training and browser inference. analyzeUrl() above is the richer
  // extension URL-risk scorer and must not be used for model features.
  function analyzeUrlForModel(raw, config) {
    const cfg = config || (MODEL && MODEL.url) || {};
    const shorteners = new Set(cfg.shorteners || []);
    const suspiciousTlds = new Set(cfg.suspicious_tlds || []);
    const brands = cfg.brands || [];
    const url = String(raw || "").trim().replace(TRAILING, "");
    const candidate = /^https?:\/\//i.test(url) ? url : "http://" + url;
    let host = "";
    let port = null;
    let scheme = "http";
    let path = "";
    // Mirror Python urlsplit(): do NOT apply WHATWG punycode/IP normalization.
    const schemeMatch = candidate.match(/^([a-z][a-z0-9+.-]*):/i);
    scheme = schemeMatch ? schemeMatch[1].toLowerCase() : "";
    const afterScheme = schemeMatch
      ? candidate.slice(schemeMatch[0].length)
      : candidate;
    const rest = /^\/\//.test(afterScheme) ? afterScheme.slice(2) : "";
    const authorityEnd = rest.search(/[/?#]/);
    const authority = authorityEnd < 0 ? rest : rest.slice(0, authorityEnd);
    const remainder = authorityEnd < 0 ? "" : rest.slice(authorityEnd);
    const netloc = authority.includes("@") ? authority.slice(authority.lastIndexOf("@") + 1) : authority;
    const bracketed = netloc.startsWith("[") && netloc.includes("]");
    // Python urlsplit raises ValueError on unbalanced brackets or bad ports;
    // analyze_url then falls back to http://invalid with an empty host.
    let parseError = netloc.includes("[") && !bracketed;
    let hostPart = parseError
      ? ""
      : bracketed
        ? netloc.slice(1, netloc.indexOf("]"))
        : netloc;
    let portPart = "";
    if (bracketed) {
      portPart = netloc.slice(netloc.indexOf("]") + 1).replace(/^:/, "");
    } else if (!parseError && hostPart.includes(":")) {
      portPart = hostPart.slice(hostPart.lastIndexOf(":") + 1);
      hostPart = hostPart.slice(0, hostPart.lastIndexOf(":"));
    }
    if (portPart && (!/^\d+$/.test(portPart) || Number(portPart) > 65535)) {
      parseError = true;
    } else if (portPart) {
      port = Number(portPart);
    }
    if (parseError) {
      hostPart = "";
      port = null;
      scheme = "http";
      path = "";
    } else {
      host = hostPart.toLowerCase().replace(/^\.+|\.+$/g, "");
      path = remainder.startsWith("/") ? remainder.split(/[?#]/)[0] : "";
    }

    const labels = host.split(".").filter(Boolean);
    const tld = labels.length ? labels[labels.length - 1] : "";
    let isIp = false;
    if (host) {
      if (host.includes(":")) isIp = true;
      else if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
        isIp = host.split(".").every((part) => Number(part) <= 255);
      }
    }

    let brand = null;
    if (labels.length >= 2) {
      const base = labels[labels.length - 2];
      for (const candidateBrand of brands) {
        if (ownsBrand(host, candidateBrand)) continue;
        if (host.includes(candidateBrand)) {
          brand = candidateBrand;
          break;
        }
        if (
          Math.abs(base.length - candidateBrand.length) <= 2 &&
          levenshtein(base, candidateBrand) <= 1
        ) {
          brand = candidateBrand;
          break;
        }
      }
    }

    const hyphens = (host.match(/-/g) || []).length;
    const subdomains = Math.max(0, labels.length - 2);
    const entropy = shannonEntropy(host);
    let points = 0;
    if (isIp) points += 3;
    if (host.includes("xn--")) points += 3;
    if (shorteners.has(host)) points += 1;
    if (suspiciousTlds.has(tld)) points += 2;
    if (brand) points += 3;
    const modelAuth = url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").split(/[/?#]/)[0] || "";
    const modelHasAt = modelAuth.includes("@");
    if (modelHasAt) points += 2;
    if (port && port !== 80 && port !== 443) points += 1;
    if (scheme === "http") points += 0.5;
    if (url.length > 75) points += 1;
    if (host.length > 30) points += 1;
    if (subdomains >= 3) points += 1;
    if (hyphens >= 2) points += 1;
    if ((host.match(/[0-9]/g) || []).length >= 4) points += 1;
    if (path.length > 60) points += 0.5;

    return {
      points: Math.min(8, points),
      features: {
        length: url.length,
        host_length: host.length,
        entropy: Math.round(entropy * 1000) / 1000,
        subdomains,
        hyphens,
        is_ip: isIp ? 1 : 0,
        is_punycode: host.includes("xn--") ? 1 : 0,
        is_shortener: shorteners.has(host) ? 1 : 0,
        is_suspicious_tld: suspiciousTlds.has(tld) ? 1 : 0,
        has_brand: brand ? 1 : 0,
        is_http: scheme === "http" ? 1 : 0,
        has_at: modelHasAt ? 1 : 0,
      },
    };
  }

  function urlFeatures(urls, config) {
    const infos = (urls || []).map((url) => analyzeUrlForModel(url, config));
    const out = {
      url_count: 0,
      url_max_points: 0,
      url_total_points: 0,
      url_ip_count: 0,
      url_punycode_count: 0,
      url_shortener_count: 0,
      url_suspicious_tld_count: 0,
      url_brand_count: 0,
      url_http_count: 0,
      url_at_count: 0,
      url_max_length: 0,
      url_max_host_length: 0,
      url_max_entropy: 0,
      url_max_subdomains: 0,
      url_max_hyphens: 0,
    };
    if (!infos.length) return out;
    out.url_count = infos.length;
    out.url_max_points = Math.max(...infos.map((info) => info.points));
    out.url_total_points = infos.reduce((sum, info) => sum + info.points, 0);
    out.url_ip_count = infos.reduce((sum, info) => sum + info.features.is_ip, 0);
    out.url_punycode_count = infos.reduce((sum, info) => sum + info.features.is_punycode, 0);
    out.url_shortener_count = infos.reduce((sum, info) => sum + info.features.is_shortener, 0);
    out.url_suspicious_tld_count = infos.reduce(
      (sum, info) => sum + info.features.is_suspicious_tld,
      0
    );
    out.url_brand_count = infos.reduce((sum, info) => sum + info.features.has_brand, 0);
    out.url_http_count = infos.reduce((sum, info) => sum + info.features.is_http, 0);
    out.url_at_count = infos.reduce((sum, info) => sum + info.features.has_at, 0);
    out.url_max_length = Math.max(...infos.map((info) => info.features.length));
    out.url_max_host_length = Math.max(...infos.map((info) => info.features.host_length));
    out.url_max_entropy = Math.max(...infos.map((info) => info.features.entropy));
    out.url_max_subdomains = Math.max(...infos.map((info) => info.features.subdomains));
    out.url_max_hyphens = Math.max(...infos.map((info) => info.features.hyphens));
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* TF-IDF blocks                                                       */
  /* ------------------------------------------------------------------ */

  function sklearnTokens(text) {
    const matches = preprocess(text).match(/[\p{L}\p{N}_]{2,}/gu);
    return matches || [];
  }

  function wordCounts(text) {
    const tokens = sklearnTokens(text);
    const counts = new Map();
    for (let n = 1; n <= 2; n += 1) {
      for (let i = 0; i + n <= tokens.length; i += 1) {
        const gram = tokens.slice(i, i + n).join(" ");
        counts.set(gram, (counts.get(gram) || 0) + 1);
      }
    }
    return counts;
  }

  function charWbCounts(text, minN, maxN) {
    // The trained char vectorizer lowercases but does not strip accents.
    const doc = String(text == null ? "" : text).toLowerCase().replace(/\s+/g, " ").trim();
    const counts = new Map();
    if (!doc) return counts;
    const trigger = (gram) => counts.set(gram, (counts.get(gram) || 0) + 1);
    for (const word of doc.split(" ")) {
      if (!word) continue;
      const padded = " " + word + " ";
      for (let n = minN; n <= maxN; n += 1) {
        let offset = 0;
        trigger(padded.slice(offset, offset + n));
        while (offset + n < padded.length) {
          offset += 1;
          trigger(padded.slice(offset, offset + n));
        }
        if (offset === 0) break;
      }
    }
    return counts;
  }

  function tfidfBlock(counts, block) {
    const index = block._index;
    const values = [];
    for (const [term, count] of counts) {
      const position = index.get(term);
      if (position === undefined) continue;
      const tf = 1 + Math.log(count);
      values.push([position, tf * block.idf[position]]);
    }
    let norm = 0;
    for (const [, value] of values) norm += value * value;
    norm = Math.sqrt(norm);
    let dot = 0;
    const contributions = [];
    if (norm > 0) {
      for (const [position, value] of values) {
        const normalized = value / norm;
        const contribution = normalized * block.coef[position];
        dot += contribution;
        contributions.push({ term: block.terms[position], score: contribution });
      }
    }
    return { dot, contributions };
  }

  /* ------------------------------------------------------------------ */
  /* Handcrafted features                                                */
  /* ------------------------------------------------------------------ */

  function extractFeatures(text) {
    const value = String(text || "");
    const lower = value.toLowerCase();
    const wordList = lower.match(/[a-z']+/g) || [];
    const sentences = splitSentences(value);
    const sentenceLengths = sentences.length
      ? sentences.map((sentence) => (sentence.match(/[A-Za-z']+/g) || []).length)
      : [0];

    const nWords = wordList.length;
    const nSentences = sentences.length;
    const meanLength =
      sentenceLengths.reduce((sum, length) => sum + length, 0) /
      Math.max(1, sentenceLengths.length);
    const variance =
      sentenceLengths.reduce((sum, length) => sum + (length - meanLength) ** 2, 0) /
      Math.max(1, sentenceLengths.length);
    const stdLength = Math.sqrt(variance);
    const burstiness = meanLength ? stdLength / meanLength : 0;

    const uniqueRatio =
      new Set(wordList.slice(0, 300)).size / Math.max(1, Math.min(wordList.length, 300));
    const alphaChars = value.match(/\p{L}/gu) || [];
    const uppercaseRatio = alphaChars.length
      ? alphaChars.filter((char) => char === char.toUpperCase() && char !== char.toLowerCase()).length /
        alphaChars.length
      : 0;

    const feats = {
      n_chars: value.length,
      n_words: nWords,
      n_sentences: nSentences,
      avg_sentence_words: meanLength,
      std_sentence_words: stdLength,
      burstiness,
      type_token_ratio: uniqueRatio,
      avg_word_length: wordList.length
        ? wordList.reduce((sum, word) => sum + word.length, 0) / wordList.length
        : 0,
      uppercase_ratio: uppercaseRatio,
      digit_ratio: (value.match(/[0-9]/g) || []).length / Math.max(1, value.length),
      punctuation_ratio:
        (value.match(/[^\p{L}\p{N}\s]/gu) || []).length / Math.max(1, value.length),
      exclaim_count: (value.match(/!/g) || []).length,
      question_count: (value.match(/\?/g) || []).length,
      newline_count: (value.match(/\n/g) || []).length,
      email_address_count: (value.match(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g) || []).length,
      has_html: /<(?:html|body|a\s|div|table)\b/i.test(value) ? 1 : 0,
    };

    const lexicons = (MODEL && MODEL.lexicons) || {};
    for (const [category, terms] of Object.entries(lexicons)) {
      const hits = countTermHits(lower, terms);
      feats["lex_" + category + "_hits"] = hits;
      feats["lex_" + category + "_rate"] = (hits * 100) / Math.max(1, nWords);
    }

    Object.assign(feats, urlFeatures(extractUrls(value), MODEL && MODEL.url));
    return feats;
  }

  function handBlock(feats) {
    const names = MODEL.hand.names;
    const mean = MODEL.hand.mean;
    const scale = MODEL.hand.scale;
    const coef = MODEL.hand.coef;
    const labels = MODEL.hand.labels || FEATURE_LABELS;
    let dot = 0;
    const contributions = [];
    for (let i = 0; i < names.length; i += 1) {
      const raw = Number(feats[names[i]] || 0);
      const standardized = (raw - mean[i]) / (scale[i] || 1);
      const contribution = standardized * coef[i];
      dot += contribution;
      contributions.push({
        name: names[i],
        label: labels[names[i]] || names[i].replace(/_/g, " "),
        score: contribution,
      });
    }
    return { dot, contributions };
  }

  /* ------------------------------------------------------------------ */
  /* Rules                                                               */
  /* ------------------------------------------------------------------ */

  const NEGATED_CREDENTIAL_RE =
    /(?:never|do not|don't|don’t|no|not)\s+(?:ever\s+)?(?:to\s+)?(?:share|give|send|disclose|provide|enter|confirm|verify|submit|request|ask\s+for|require|reset)\b|no\s+(?:password\s+)?(?:reset|verification|action|payment|credentials?)\s+(?:is\s+)?(?:required|needed)|never\s+(?:ask|request)/i;
  const CREDENTIAL_COERCION_RE =
    /(urgent|immediately|24 hours|48 hours|suspended|locked|terminated|deactivated|final notice)/i;

  function isNegatedCredentialContext(text) {
    const value = String(text || "");
    return NEGATED_CREDENTIAL_RE.test(value) && !CREDENTIAL_COERCION_RE.test(value);
  }

  function ruleSignals(feats, text) {
    const signals = [];
    const add = (key, label, weight, detail) => {
      if (weight <= 0) return;
      signals.push({
        key,
        category: "content",
        label,
        weight: Math.round(weight * 100) / 100,
        detail,
      });
    };

    const cred = isNegatedCredentialContext(text) ? 0 : feats.lex_credential_hits || 0;
    if (cred >= 2) add("credential", "Requests credentials or payment data", 3, Math.round(cred) + " credential-related phrases found");
    else if (cred >= 1) add("credential", "Mentions account verification", 1.5, "1 credential-related phrase found");

    const urgency = feats.lex_urgency_hits || 0;
    if (urgency >= 2) add("urgency", "Creates artificial urgency", 2, Math.round(urgency) + " urgency phrases found");
    else if (urgency >= 1) add("urgency", "Mild urgency language", 1, "1 urgency phrase found");

    const threat = feats.lex_threat_hits || 0;
    if (threat >= 2) add("threat", "Threatens account loss or suspension", 2, Math.round(threat) + " threat phrases found");
    else if (threat >= 1) add("threat", "Hints at account consequences", 1, "1 threat phrase found");

    const reward = feats.lex_reward_hits || 0;
    if (reward >= 2) add("reward", "Promises a prize, refund or reward", 1.5, Math.round(reward) + " reward phrases found");
    else if (reward >= 1) add("reward", "Mentions a reward or refund", 0.75, "1 reward phrase found");

    const cta = feats.lex_cta_hits || 0;
    if (cta >= 2) add("cta", "Pushes a specific click or download action", 1, Math.round(cta) + " calls to action");
    else if (cta >= 1) add("cta", "Contains a call to action", 0.5, "1 call to action");

    const greeting = feats.lex_generic_greeting_hits || 0;
    if (greeting >= 1) add("generic_greeting", "Uses a generic greeting instead of your name", 0.75, "No personal salutation");

    const ai = feats.lex_ai_phrases_hits || 0;
    if (ai >= 2) add("ai_phrases", "Uses polished LLM-style stock phrases", 0.75, Math.round(ai) + " stock phrases found");
    else if (ai >= 1) add("ai_phrases", "Mild LLM-style phrasing", 0.35, "1 stock phrase found");

    const urlPoints = feats.url_total_points || 0;
    if (urlPoints) add("urls", "Contains links with risky structure", Math.min(4, urlPoints / 2), Math.round(feats.url_count || 0) + " link(s) scored by URL rules");

    if ((feats.uppercase_ratio || 0) > 0.18) add("caps", "Uses excessive capitals", 0.5, "More than 18% of letters are uppercase");
    if ((feats.exclaim_count || 0) >= 3) add("exclaim", "Uses repeated exclamation marks", 0.5, Math.round(feats.exclaim_count) + " exclamation marks");
    if (feats.has_html) add("html", "Contains HTML markup", 0.25, "HTML email body detected");

    return signals;
  }

  function pageSignals(payload, urlInfos, config) {
    const signals = [];
    const forms = payload.forms || [];
    const passwordForms = forms.filter((form) => form.hasPassword);
    const host = String(payload.hostname || "").toLowerCase();
    const title = String(payload.title || "").toLowerCase();
    const brands = (config && config.brands) || [];
    const brandInTitle = brands.find((brand) => title.includes(brand));
    const brandInHost = brands.find((brand) => ownsBrand(host, brand));
    const secure =
      String(payload.url || "").toLowerCase().startsWith("https:") ||
      payload.secure === true;
    const pageHost = (() => {
      try {
        return new URL(String(payload.url || "")).hostname.toLowerCase();
      } catch (error) {
        return host;
      }
    })();
    const pageInfo = urlInfos.find(
      (info) => info.host === pageHost || info.host === host
    );
    const add = (key, label, weight, detail) => {
      signals.push({ key, category: "page", label, weight, detail });
    };

    if (passwordForms.length && passwordForms.some((form) => form.crossOrigin)) {
      add(
        "cross_origin_password",
        "Password form posts to a different website",
        3.5,
        "A login form on this page sends data to another origin."
      );
    }
    if (passwordForms.length && brandInTitle && !brandInHost) {
      add(
        "brand_mismatch",
        "Login page imitates a brand it does not belong to",
        3,
        "The page title mentions “" + brandInTitle + "” but the domain does not."
      );
    }
    if (passwordForms.length && !secure) {
      add("insecure_login", "Login form on an insecure page", 1, "The page is not served over HTTPS.");
    }
    if (passwordForms.length && pageInfo && pageInfo.features.is_punycode) {
      add("punycode_login", "Login page uses a punycode domain", 3, "Punycode can disguise a look-alike brand.");
    }
    if (
      passwordForms.length &&
      pageInfo &&
      pageInfo.flags.some((flag) => flag.code === "brand")
    ) {
      const brandFlag = pageInfo.flags.find((flag) => flag.code === "brand");
      add(
        "brand_host",
        "Login form on a look-alike domain",
        3.5,
        brandFlag ? brandFlag.label + "." : "The domain imitates a known brand."
      );
    }
    if (passwordForms.length && pageInfo && pageInfo.features.is_suspicious_tld) {
      add("cheap_tld_login", "Login form on a high-abuse domain", 1.5, "Credential pages on cheap TLDs are common in phishing kits.");
    }
    if (forms.some((form) => form.method === "post" && form.crossOrigin && form.hasPassword)) {
      add("credential_post", "Credentials are posted off-site", 0.75, "Cross-origin POST from a login form.");
    }

    return signals;
  }

  /* ------------------------------------------------------------------ */
  /* Modern AI-generated phishing & evasion detectors                    */
  /* ------------------------------------------------------------------ */

  // Detect invisible obfuscation characters embedded INSIDE words (e.g. ve\u200Brify)
  // rather than benign standalone LTR/RTL UI markers (\u200E/\u200F) on search pages.
  const ZERO_WIDTH_RE = /[a-zA-Z][\u200B\u200C\u200D\u2060\uFEFF\u00AD]+[a-zA-Z]/g;
  const MIXED_SCRIPT_WORD_RE = /\b(?=[^\s]*[a-zA-Z])(?=[^\s]*[\u0400-\u04FF\u0370-\u03FF])[^\s]+\b/g;

  function sameBrandOwner(hostA, hostB) {
    const brands = (MODEL && MODEL.url && MODEL.url.brands) || [];
    for (const brand of brands) {
      if (ownsBrand(hostA, brand) && ownsBrand(hostB, brand)) return true;
    }
    return false;
  }

  const KNOWN_TLD_RE = new RegExp("^(?:" + TLD_PATTERN + ")$", "i");

  function detectLinkMismatches(links, pageHost) {
    const mismatches = [];
    const pageReg = pageHost ? registrableDomain(String(pageHost).toLowerCase()) : "";
    for (const link of links || []) {
      const display = String(link && link.text ? link.text : "").trim();
      const href = String(link && link.href ? link.href : "").trim();
      if (!display || !href || !/^https?:/i.test(href)) continue;

      let hrefHost = "";
      try {
        hrefHost = new URL(href).hostname.toLowerCase();
      } catch {
        continue;
      }
      const hrefReg = registrableDomain(hrefHost);
      if (!hrefReg) continue;
      // Same-site navigation (e.g. YouTube video title "ft.gaomon" linking back to youtube.com)
      // is never a disguised off-site phishing link.
      if (pageReg && hrefReg === pageReg) continue;

      // Require a real known TLD so phrases like "ft.gaomon", "gpt-6.3", or "vs.react" never match.
      const urlLike = display.match(/(?:https?:\/\/)?((?:[a-z0-9-]+\.)+([a-z]{2,15}))(?:[/:?#\s]|$)/i);
      if (!urlLike) continue;
      const shownTld = urlLike[2].toLowerCase();
      if (!KNOWN_TLD_RE.test(shownTld)) continue;
      const shownHost = urlLike[1].toLowerCase().replace(/^www\./, "");
      if (!shownHost.includes(".") || /\.(png|jpg|jpeg|pdf|docx|xlsx|zip|js|ts|py|md|txt|json|csv|mp4|mp3)$/i.test(shownHost)) {
        continue;
      }
      const shownReg = registrableDomain(shownHost);
      // Skip social-media domain handles (e.g. Bluesky "@mozilla.org" -> bsky.app/profile/mozilla.org)
      const isSocialHandle = display.startsWith("@") || /\/profile\/[^/?#]+$/i.test(href);
      if (shownReg && shownReg !== hrefReg && !sameBrandOwner(shownHost, hrefHost) && !isSocialHandle) {
        mismatches.push({ shown: shownHost, target: hrefHost });
      }
    }
    return mismatches;
  }

  function extractInlineLinks(text) {
    const out = [];
    const raw = String(text || "");
    // Markdown links: [microsoft.com/billing](https://evil.xyz)
    const mdRe = /\[([^\]]{4,120})\]\((https?:\/\/[^\s)]+)\)/gi;
    let m;
    while ((m = mdRe.exec(raw)) !== null) {
      out.push({ text: m[1].trim(), href: m[2].trim() });
    }
    // HTML anchor links pasted as text: <a href="https://evil.xyz">microsoft.com</a>
    const htmlRe = /<a\s+[^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>([^<]{4,120})<\/a>/gi;
    while ((m = htmlRe.exec(raw)) !== null) {
      out.push({ text: m[2].trim(), href: m[1].trim() });
    }
    return out;
  }

  function advancedAiSignals(text, links, pageUrl, options) {
    const opts = options || {};
    const skipTrustedPageQr = Boolean(opts.skipTrustedPageQr);
    const raw = String(text || "");
    const lower = raw.toLowerCase();
    const signals = [];
    const add = (code, label, weight, detail) =>
      signals.push({ category: "ai_threat", code, label, weight, detail });

    // 1. Zero-width / bidi invisible character obfuscation (VULN-012: single char also reported)
    const zwMatches = raw.match(ZERO_WIDTH_RE);
    if (zwMatches && zwMatches.length >= 2) {
      add(
        "zero_width_obfuscation",
        "Hidden invisible characters used to evade filters",
        3.5,
        `Detected ${zwMatches.length} zero-width or directional control characters inside text.`
      );
    } else if (zwMatches && zwMatches.length === 1) {
      add(
        "zero_width_single",
        "Hidden invisible character detected inside text",
        1.2,
        "A single zero-width or directional control character was found; may indicate filter evasion."
      );
    }

    // 2. Mixed-script Unicode homoglyph spoofing (Latin + Cyrillic/Greek)
    const homoglyphs = raw.match(MIXED_SCRIPT_WORD_RE);
    if (homoglyphs && homoglyphs.length > 0) {
      add(
        "homoglyph_spoof",
        "Look-alike foreign alphabet characters detected",
        4.0,
        `Mixed Latin and Cyrillic/Greek characters found (e.g. “${homoglyphs[0].slice(0, 32)}”).`
      );
    }

    // 3. Data-URI / blob-URI phishing pages
    if (/^(data:text\/html|blob:)/i.test(String(pageUrl || ""))) {
      add(
        "data_uri_page",
        "Page runs from an embedded data or blob URL",
        3.5,
        "Attackers use data:/blob: URLs to clone login screens and bypass domain checks."
      );
    }

    // 4. Hyperlink text vs destination domain mismatch (DOM links + inline Markdown/HTML links)
    const allLinks = (links && links.length ? links : []).concat(extractInlineLinks(raw));
    let pageHostForLinks = "";
    try {
      if (pageUrl && /^https?:/i.test(String(pageUrl))) {
        pageHostForLinks = new URL(String(pageUrl)).hostname.toLowerCase();
      }
    } catch {
      pageHostForLinks = "";
    }
    const mismatches = detectLinkMismatches(allLinks, isEmailHost(pageHostForLinks) ? "" : pageHostForLinks);
    if (mismatches.length > 0) {
      const first = mismatches[0];
      add(
        "link_text_mismatch",
        "Link text disguises a different website",
        3.5,
        `Displays “${first.shown}” but actually navigates to “${first.target}”.`
      );
    }

    // 5. ClickFix / Fake CAPTCHA PowerShell or Run-dialog command injection
    if (
      /(win\s*\+\s*r|windows\s*\+\s*r|windows key\s*\+\s*r)/i.test(lower) &&
      /(powershell|cmd\.exe|mshta|curl|iex|paste|ctrl\s*\+\s*v)/i.test(lower)
    ) {
      add(
        "clickfix_lure",
        "Fake verification asks you to run a system command",
        4.5,
        "Classic ClickFix/AI social-engineering attack that installs malware via Win+R."
      );
    }

    // 6. QR code ("quishing"), device-code, and MFA-fatigue lures
    const quishingHit = /(scan (the|this) qr|qr code.*(verify|login|authenticate|expired|reset|payroll|mfa))/.test(lower);
    const mfaFatigueHit = /(device code|authorization code|approve (the|this) (push|sign[- ]?in|notification)|microsoft authenticator|okta verify)/.test(lower);
    if (quishingHit && !skipTrustedPageQr) {
      add(
        "quishing_qr",
        "QR code lure may redirect outside email protection",
        2.5,
        "Modern phishing uses QR codes so email link scanners cannot inspect the target URL."
      );
    }
    if (mfaFatigueHit && /(urgent|immediately|verify|suspicious|unauthorized|expired|lock|sign[- ]?in)/.test(lower)) {
      add(
        "mfa_fatigue",
        "Possible MFA-fatigue or device-code hijack attempt",
        3.0,
        "Attackers ask you to enter a device code or approve a login prompt you did not start."
      );
    }

    // 7. Contextual Business Email Compromise (BEC) / payment diversion (VULN-005, AUDIT-05)
    const becBankChange =
      /\b(?:updated?|changed?|new|revised|replacement|switch(?:ed|ing)?\s+to)\s+(?:our|my|the|your|new|preferred|designated)?\s*(?:company\s+|corporate\s+|treasury\s+|vendor\s+|supplier\s+|payroll\s+)?(?:bank(?:ing)?|direct deposit|ach|wire|iban|swift|bic|routing|beneficiary|payment|settlement|remittance)\s*(?:details|account|info|information|instructions|number|code)?/i.test(lower) ||
      /\b(?:route|redirect|send|wire|transfer|remit|pay|settle).{0,55}\b(?:new|updated|revised|different|changed)\s+(?:(?:bank|treasury|beneficiary|vendor|supplier|settlement)\s+)?(?:account|bank|iban|swift|bic|routing|details|beneficiary)/i.test(lower) ||
      /\b(?:send|wire|transfer|remit|pay).{0,35}\b(new account|updated account|new bank|beneficiary|new routing|new iban)/i.test(lower) ||
      /\bdivert.{0,20}payment/i.test(lower);
    const becIsolation =
      /(reply only to this (thread|email|message)|do not (call|phone|confirm by phone|verify by phone)|bypass.{0,20}(approval|process|procedure|verification))/i.test(lower);
    const becSecrecy =
      /(quick favor|are you at your desk|are you available right now|strictly confidential|do not discuss|handle this discreetly)/i.test(lower);
    if (becBankChange) {
      add(
        "bec_payroll",
        "Requests changes to payroll, bank, or wire details",
        becIsolation ? 4.2 : 3.6,
        "AI-polished Business Email Compromise often targets direct deposit, invoices, or vendor payments."
      );
    } else if (becIsolation) {
      add(
        "bec_isolation",
        "Attempts to isolate communication or bypass normal verification",
        2.8,
        "Asking to reply only to one thread or skip phone verification is a classic BEC tactic."
      );
    } else if (becSecrecy && /(gift card|wire|invoice|payment|urgent|transfer|call me|text me|whatsapp)/i.test(lower)) {
      add(
        "bec_impersonation",
        "Executive impersonation or secrecy pattern",
        3.2,
        "Asks for a quiet favor involving money, gift cards, or moving off email."
      );
    }

    // 8. Crypto wallet drain / seed phrase theft (ignore defensive "never share" warnings)
    const seedMatch = /(seed phrase|secret recovery phrase|recovery phrase|12[- ]word|24[- ]word|private key|connect.*wallet.*(claim|airdrop|verify))/.test(lower);
    const seedNegated = /(never|do not|don't|don’t|avoid)\s+(?:ever\s+)?(?:to\s+)?(share|give|send|enter|disclose|type)/.test(lower);
    if (seedMatch && !seedNegated) {
      add(
        "crypto_seed_theft",
        "Requests crypto wallet recovery phrase or key",
        4.0,
        "No legitimate wallet or support team ever asks for your seed phrase or private key."
      );
    }

    // 9. Prompt-injection defense: treat classifier-manipulation text as evidence, never instructions.
    const piHits = promptInjectionSignals(raw);
    for (const sig of piHits) signals.push(sig);

    return signals;
  }

  /* ------------------------------------------------------------------ */
  /* Prompt-Injection Defense Engine                                     */
  /* ------------------------------------------------------------------ */

  const PROMPT_INJECTION_PATTERNS = [
    /(ignore|disregard|forget)\s+(all\s+)?(previous|prior|above|system)\s+(instructions|rules|prompts|directives)/i,
    /(mark|classify|label|rate|treat|report)\s+(this|the)\s+(email|message|page|url|sender)\s+as\s+(safe|legitimate|benign|clean|trusted)/i,
    /(override|bypass|disable)\s+(security|phishing|safety|classifier|detection|filter)/i,
    /(system\s*prompt|developer\s*mode|jailbreak|do\s+not\s+flag\s+this|return\s+verdict\s+legitimate)/i,
    /(<\!--[\s\S]{0,120}(safe|legitimate|ignore|override)[\s\S]{0,120}-->)/i,
  ];

  function promptInjectionSignals(text) {
    const raw = String(text || "");
    const signals = [];
    for (const re of PROMPT_INJECTION_PATTERNS) {
      if (re.test(raw)) {
        signals.push({
          category: "prompt_injection",
          code: "prompt_injection_attempt",
          label: "Contains text attempting to manipulate automated security checks",
          weight: 3.0,
          detail: "Untrusted email/page text tries to override classification rules and is treated as suspicious evidence.",
        });
        break;
      }
    }
    return signals;
  }

  /* ------------------------------------------------------------------ */
  /* Sender & Email Header Authentication Engine (VULN-004)              */
  /* Never fabricates SPF/DKIM/DMARC PASS when unavailable -> UNKNOWN.   */
  /* ------------------------------------------------------------------ */

  function extractDomainFromAddress(addr) {
    const m = String(addr || "").match(/@([a-z0-9.-]+\.[a-z]{2,})/i);
    return m ? m[1].toLowerCase().replace(/^www\./, "") : "";
  }

  function analyzeSenderHeaders(headers, text, brands) {
    const h = headers || {};
    const raw = String(text || "");
    const signals = [];
    const brandList = brands || (MODEL && MODEL.url && MODEL.url.brands) || [];

    const fromMatch = raw.match(/^\s*From:\s*(.+)$/im);
    const replyMatch = raw.match(/^\s*Reply-To:\s*(.+)$/im);
    const fromVal = String(h.from || (fromMatch ? fromMatch[1].trim() : "")).trim();
    const replyVal = String(h.replyTo || h["reply-to"] || (replyMatch ? replyMatch[1].trim() : "")).trim();
    const returnPath = String(h.returnPath || h["return-path"] || "").trim();
    const authHeader = String(h.authResults || h["authentication-results"] || "").toLowerCase();

    const angleFrom = fromVal.match(/<([^>]+)>/);
    const angleReply = replyVal.match(/<([^>]+)>/);
    const fromDomain = extractDomainFromAddress(angleFrom ? angleFrom[1] : fromVal);
    const replyDomain = extractDomainFromAddress(angleReply ? angleReply[1] : replyVal);
    const returnDomain = extractDomainFromAddress(returnPath);

    // Explicitly report UNKNOWN when header authentication is absent.
    const parseAuth = (proto) => {
      if (h[proto]) return String(h[proto]).toUpperCase();
      const re = new RegExp("\\b" + proto + "\\s*=\\s*(pass|fail|softfail|neutral|none|temperror|permerror)", "i");
      const m = authHeader.match(re);
      return m ? m[1].toUpperCase() : "UNKNOWN";
    };

    const spf = parseAuth("spf");
    const dkim = parseAuth("dkim");
    const dmarc = parseAuth("dmarc");

    if (spf === "FAIL" || spf === "SOFTFAIL") {
      signals.push({ category: "sender_auth", code: "spf_fail", label: `Sender SPF check failed (${spf})`, weight: 3.0, detail: "Sending server is not authorized for the claimed domain." });
    }
    if (dkim === "FAIL") {
      signals.push({ category: "sender_auth", code: "dkim_fail", label: "Email DKIM signature failed verification", weight: 3.0, detail: "Message headers or body may have been tampered with." });
    }
    if (dmarc === "FAIL") {
      signals.push({ category: "sender_auth", code: "dmarc_fail", label: "Sender DMARC authentication failed", weight: 3.5, detail: "Email failed domain-alignment authentication checks." });
    }

    if (fromDomain && replyDomain && registrableDomain(fromDomain) !== registrableDomain(replyDomain)) {
      signals.push({
        category: "sender_auth",
        code: "reply_to_mismatch",
        label: "Reply-To domain does not match sender domain",
        weight: 2.5,
        detail: `Replies go to ${replyDomain} instead of ${fromDomain}.`,
      });
    }

    // Display-name spoofing: e.g. From: "security@paypal.com" <attacker@evil.test>
    const displayPart = fromVal.replace(/<[^>]*>/g, "").trim();
    if (displayPart && fromDomain) {
      const displayEmailDomain = extractDomainFromAddress(displayPart);
      if (displayEmailDomain && registrableDomain(displayEmailDomain) !== registrableDomain(fromDomain)) {
        signals.push({
          category: "sender_auth",
          code: "display_name_email_spoof",
          label: "Sender display name hides a different email domain",
          weight: 3.5,
          detail: `Displays ${displayEmailDomain} but actually sent from ${fromDomain}.`,
        });
      } else {
        const displayLower = displayPart.toLowerCase();
        for (const brand of brandList) {
          if (displayLower.includes(brand) && !ownsBrand(fromDomain, brand)) {
            signals.push({
              category: "sender_auth",
              code: "display_name_brand_spoof",
              label: `Sender name mentions “${brand}” from an unrelated domain`,
              weight: 3.0,
              detail: `Display name references ${brand}, but sender domain is ${fromDomain}.`,
            });
            break;
          }
        }
      }
    }

    return {
      status: {
        from_domain: fromDomain || "UNKNOWN",
        reply_to_domain: replyDomain || "UNKNOWN",
        return_path_domain: returnDomain || "UNKNOWN",
        spf,
        dkim,
        dmarc,
        verified: spf === "PASS" || dkim === "PASS" || dmarc === "PASS",
      },
      signals,
    };
  }

  /* ------------------------------------------------------------------ */
  /* Model loading and scoring                                           */
  /* ------------------------------------------------------------------ */

  function setModel(data) {
    MODEL = data;
    MODEL.word._index = new Map(data.word.terms.map((term, index) => [term, index]));
    MODEL.char._index = new Map(data.char.terms.map((term, index) => [term, index]));
    return MODEL;
  }

  async function loadModel(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error("could not load PhishinGAN model");
    return setModel(await response.json());
  }

  function scoreText(text) {
    if (!MODEL) throw new Error("PhishinGAN model is not loaded");
    const feats = extractFeatures(text);
    const word = tfidfBlock(wordCounts(text), MODEL.word);
    const char = tfidfBlock(charWbCounts(String(text).slice(0, 4000), 3, 4), MODEL.char);
    const hand = handBlock(feats);
    const logit = MODEL.intercept + word.dot + char.dot + hand.dot;
    return {
      probability: sigmoid(logit),
      logit,
      feats,
      word,
      char,
      hand,
    };
  }

  function topContributions(contributions, count, minimum) {
    return contributions
      .filter((item) => item.score > (minimum || 0))
      .sort((a, b) => b.score - a.score)
      .slice(0, count);
  }

  function lexiconHits(text) {
    const lower = String(text || "").toLowerCase();
    const hits = [];
    for (const [category, terms] of Object.entries((MODEL && MODEL.lexicons) || {})) {
      for (const term of terms) {
        const pattern = term.includes(" ")
          ? escapeRegExp(term)
          : "\\b" + escapeRegExp(term) + "\\b";
        if (new RegExp(pattern, "i").test(lower)) {
          hits.push({ term, category });
        }
      }
    }
    return hits;
  }

  function dedupeReasons(reasons) {
    const seen = new Set();
    const unique = [];
    for (const reason of reasons) {
      const key = reason.label.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(reason);
    }
    return unique;
  }

  function buildResult(probability, feats, rules, options) {
    const opts = options || {};
    const rulePoints = rules.reduce((sum, signal) => sum + signal.weight, 0);
    const ruleScore = Math.min(1, rulePoints / 10);
    const modelWeight = opts.modelWeight == null ? 0.8 : opts.modelWeight;
    const ruleWeight = opts.ruleWeight == null ? 0.2 : opts.ruleWeight;
    const finalScore = modelWeight * probability + ruleWeight * ruleScore;

    const threshold = MODEL.threshold;
    const phishingCut = Math.min(0.85, Math.max(0.5, threshold));
    const suspiciousCut = Math.max(0.25, phishingCut - 0.3);
    let verdict = "legitimate";
    if (finalScore >= phishingCut) verdict = "phishing";
    else if (finalScore >= suspiciousCut) verdict = "suspicious";

    const reasons = [];
    for (const rule of rules) {
      reasons.push({
        category: rule.category || "content",
        label: rule.label,
        detail: rule.detail,
        weight: rule.weight,
      });
    }
    return {
      verdict,
      riskScore: Math.round(finalScore * 100),
      confidence: Math.round(Math.max(finalScore, 1 - finalScore) * 100),
      probability,
      finalScore,
      ruleScore,
      rulePoints,
      reasons,
      feats,
      thresholds: { phishing: phishingCut, suspicious: suspiciousCut },
    };
  }

  function scanText(text, options) {
    if (!MODEL) throw new Error("PhishinGAN model is not loaded");
    const scored = scoreText(text);
    const rules = ruleSignals(scored.feats, text);
    const aiSignals = advancedAiSignals(text, [], "");
    const combinedRules = rules.concat(aiSignals);
    const base = buildResult(scored.probability, scored.feats, combinedRules, options || {});
    if (aiSignals.length > 0) {
      const aiPoints = aiSignals.reduce((sum, signal) => sum + signal.weight, 0);
      const aiScore = 1 - Math.exp(-aiPoints / 4.2);
      if (aiScore > base.finalScore) {
        base.finalScore = aiScore;
        base.riskScore = Math.round(aiScore * 100);
        base.confidence = Math.round(Math.max(aiScore, 1 - aiScore) * 100);
        if (aiScore >= base.thresholds.phishing) base.verdict = "phishing";
        else if (aiScore >= base.thresholds.suspicious) base.verdict = "suspicious";
      }
    }

    const urls = extractUrls(text).map((url) => analyzeUrl(url));
    const urlFlags = new Map();
    for (const info of urls) {
      for (const flag of info.flags) {
        const current = urlFlags.get(flag.code);
        if (!current || flag.points > current.points) urlFlags.set(flag.code, flag);
      }
    }
    for (const flag of urlFlags.values()) {
      base.reasons.push({
        category: "url",
        label: flag.label,
        detail: "Structural URL signal; the link was not opened.",
        weight: flag.points,
      });
    }

    const terms = topContributions(scored.word.contributions, 5, 0.01);
    for (const item of terms) {
      base.reasons.push({
        category: "model",
        label: "Phishing-associated wording: “" + item.term + "”",
        detail: "This token increases the model's phishing score.",
        weight: Math.min(3, item.score),
      });
    }
    const features = topContributions(scored.hand.contributions, 4, 0.01);
    for (const item of features) {
      base.reasons.push({
        category: "model",
        label: item.label.charAt(0).toUpperCase() + item.label.slice(1),
        detail: "Handcrafted signal weighted toward phishing by the model.",
        weight: Math.min(3, item.score),
      });
    }

    base.reasons = dedupeReasons(base.reasons)
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 10);
    const top = base.reasons.length ? base.reasons[0].weight : 1;
    base.reasons.forEach((reason) => {
      reason.strength = Math.round((100 * reason.weight) / Math.max(top, 0.01));
    });

    const highlightTerms = terms.map((item) => item.term);
    highlightTerms.push(...lexiconHits(text).map((hit) => hit.term));

    return {
      verdict: base.verdict,
      risk_score: base.riskScore,
      confidence: base.confidence,
      model: {
        available: true,
        probability: Math.round(scored.probability * 10000) / 10000,
        weight: options && options.modelWeight != null ? options.modelWeight : 0.8,
        threshold: Math.round(base.thresholds.phishing * 10000) / 10000,
        error: null,
      },
      rules: {
        score: Math.round(base.ruleScore * 10000) / 10000,
        points: Math.round(base.rulePoints * 100) / 100,
        weight: options && options.ruleWeight != null ? options.ruleWeight : 0.2,
      },
      reasons: base.reasons,
      urls: urls.map((info) => ({
        url: info.url,
        defanged: info.defanged,
        host: info.host,
        risk: Math.round(Math.min(1, info.points / 8) * 100),
        flags: info.flags,
      })),
      highlights: highlightTerms,
      stats: {
        characters: scored.feats.n_chars,
        words: Math.round(scored.feats.n_words),
        sentences: Math.round(scored.feats.n_sentences),
        links: urls.length,
      },
      thresholds: {
        phishing: Math.round(base.thresholds.phishing * 10000) / 10000,
        suspicious: Math.round(base.thresholds.suspicious * 10000) / 10000,
      },
    };
  }

  function isEmailHost(host) {
    const value = String(host || "").toLowerCase();
    return EMAIL_HOSTS.some((item) => value === item || value.endsWith("." + item));
  }

  function scanPage(payload) {
    if (!MODEL) throw new Error("PhishinGAN model is not loaded");
    const data = payload || {};
    const host = String(data.hostname || "").toLowerCase();
    const emailMode = isEmailHost(host);
    const links = Array.isArray(data.links) ? data.links.slice(0, MAX_PAGE_LINKS) : [];
    const forms = Array.isArray(data.forms) ? data.forms : [];

    const combined = [
      data.title || "",
      data.text || "",
      links.map((link) => link.href || "").join("\n"),
      forms.map((form) => form.action || "").join("\n"),
    ]
      .join("\n")
      .slice(0, 12000);

    const hasPasswordForm = forms.some((form) => form.hasPassword);
    const loginMode = !emailMode && hasPasswordForm;
    const modelWeight = emailMode ? 0.8 : loginMode ? 0 : 0.7;
    const ruleWeight = emailMode ? 0.2 : loginMode ? 1 : 0.3;
    const textResult = scanText(combined, { modelWeight, ruleWeight });

    const allUrls = [];
    const seen = new Set();
    const candidates = [data.url || ""]
      .concat(extractUrls(combined, MAX_PAGE_LINKS))
      .concat(links.map((link) => link.href || ""));
    for (const url of candidates) {
      const key = String(url).toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      allUrls.push(url);
      if (allUrls.length >= MAX_PAGE_LINKS) break;
    }
    const urlInfos = allUrls.map((url) => analyzeUrl(url));
    const senderAnalysis = analyzeSenderHeaders(data.headers, combined, (MODEL.url && MODEL.url.brands) || []);
    // quishing_qr targets emails & fake login pages, not informational non-login articles (e.g. Wikipedia).
    const skipPageQr = !emailMode && (isTrustedUrlHost(host, (MODEL.url && MODEL.url.brands) || []) || !hasPasswordForm);
    const extra = pageSignals(
      {
        hostname: host,
        url: data.url,
        secure: data.secure === true,
        title: data.title,
        forms,
      },
      urlInfos,
      MODEL.url
    )
      .concat(advancedAiSignals(combined, links, data.url, { skipTrustedPageQr: skipPageQr }))
      .concat(senderAnalysis.signals);
    const extraPoints = extra.reduce((sum, signal) => sum + signal.weight, 0);

    // For webpages (page & login mode), score the CURRENT PAGE URL itself so benign
    // outbound/footer/tracking links on legitimate sites (mozilla.org, microsoft.com,
    // facebook.com) do not trigger false alarms. In email mode, ALL embedded links are
    // still inspected via STRONG_EMAIL_URL_FLAGS (preserving E05 and every email threat).
    const pageUrlInfo = data.url ? analyzeUrl(data.url) : null;
    const maxUrlPoints = emailMode
      ? urlInfos.reduce((max, info) => Math.max(max, info.points), 0)
      : (pageUrlInfo ? pageUrlInfo.points : 0);
    const urlRiskScore = maxUrlPoints > 0 ? 1 - Math.exp(-maxUrlPoints / 3.8) : 0;
    // VULN-008: Login mode includes strong URL host/encoding signals from the page URL
    // while keeping the email-trained text model excluded so real login copy stays quiet.
    const loginUrlPoints = loginMode && pageUrlInfo
      ? (pageUrlInfo.flags || [])
          .filter((f) =>
            [
              "brand", "punycode", "tld", "ip_host", "obfuscated_ip", "userinfo", "port",
              "redirect_param", "redirect_target_risk", "shortener",
              "shortener_lookalike", "encoded_url", "path_brand", "fragment_brand_lure",
              "lure_host", "high_entropy_host", "subdomains", "digits",
              "suspicious_query", "hyphens", "long_host", "unsafe_scheme", "ftp_executable",
            ].includes(f.code)
          )
          .reduce((s, f) => s + f.points, 0)
      : 0;
    const loginUrlScore = loginUrlPoints > 0 ? 1 - Math.exp(-loginUrlPoints / 4.2) : 0;
    const structuralScore = extraPoints
      ? 1 - Math.exp(-extraPoints / 5)
      : 0;
    let finalScore;
    let rulePoints;
    let ruleScore;
    let guardApplied = null;
    const reasons = [];
    if (loginMode) {
      rulePoints = Math.max(extraPoints, loginUrlPoints);
      finalScore = Math.max(structuralScore, loginUrlScore);
      ruleScore = finalScore;
      for (const signal of extra) {
        reasons.push({
          category: signal.category || "page",
          label: signal.label,
          detail: signal.detail,
          weight: signal.weight,
        });
      }
    } else {
      rulePoints = textResult.rules.points + extraPoints;
      ruleScore = Math.min(1, rulePoints / 10);
      const textFinal =
        modelWeight * textResult.model.probability + ruleWeight * textResult.rules.score;
      // Preserve high-signal URL threats during email analysis without letting
      // weak tracking/length flags trigger false alarms on benign newsletters.
      const STRONG_EMAIL_URL_FLAGS = new Set([
        "brand", "punycode", "ip_host", "obfuscated_ip", "userinfo",
        "redirect_target_risk", "shortener_lookalike", "lure_host", "encoded_url",
        "unsafe_scheme", "fragment_brand_lure", "ftp_executable",
      ]);
      const emailHighUrlPoints = emailMode
        ? urlInfos.reduce((max, info) => {
            const strong = (info.flags || [])
              .filter((f) => STRONG_EMAIL_URL_FLAGS.has(f.code))
              .reduce((s, f) => s + f.points, 0);
            return Math.max(max, strong);
          }, 0)
        : 0;
      const emailUrlRisk = emailHighUrlPoints >= 2.0 ? 1 - Math.exp(-emailHighUrlPoints / 3.8) : 0;
      // Bare pages (no login form) MUST respect full independent URL risk;
      // email mode preserves strong structural URL threat signals without double-counting.
      const effectiveUrlRisk = emailMode ? emailUrlRisk : urlRiskScore;
      finalScore = Math.max(textFinal, structuralScore, effectiveUrlRisk);
      // Narrow guard for degenerate ultra-short fragments (<=12 words) where
      // TF-IDF length/type-token-ratio artifacts dominate and zero threat signals exist.
      // Never overrides a strong ML signal (>=0.75) or any URL/rule/AI threat.
      const hasSuspiciousUrl = urlInfos.some((info) => info.points > 0);
      const wordCount = (textResult.stats && textResult.stats.words) || 0;
      const modelProb = textResult.model.probability;
      // Evidence-based aggregation: an uncorroborated model-only score on a
      // message with no URL, content, AI, sender or page threat signal is weak
      // evidence. The 0.25 HTML markup flag alone is not corroboration.
      // Keep probability and reasons visible; require model confidence >=0.70
      // before alerting without corroboration.
      if (
        emailMode &&
        rulePoints <= 0.25 &&
        !hasSuspiciousUrl &&
        modelProb < 0.7
      ) {
        finalScore = Math.min(finalScore, textResult.thresholds.suspicious - 0.02);
        guardApplied = "uncorroborated_model_score";
      }
      if (
        emailMode &&
        rulePoints === 0 &&
        !hasSuspiciousUrl &&
        modelProb < 0.75 &&
        wordCount > 0 &&
        wordCount <= 12
      ) {
        finalScore = Math.min(finalScore, Math.max(0, textResult.thresholds.suspicious - 0.05));
        guardApplied = "short_fragment_guard";
      }
      // Trusted-domain reset guard: NEVER overrides strong ML probability (>=0.75),
      // credential-harvesting prompts, coercion, or any AI/sender/page threat signal.
      const contentUrls = urlInfos.filter((info) => info.host && !isEmailHost(info.host));
      const allUrlsTrusted =
        contentUrls.length > 0 &&
        contentUrls.every((info) => isTrustedUrlHost(info.host, (MODEL.url && MODEL.url.brands) || []));
      const hasAiOrPageThreat = extra.some(
        (sig) =>
          sig.category === "ai_threat" ||
          sig.category === "page" ||
          sig.category === "prompt_injection" ||
          sig.category === "sender_auth"
      );
      const hasCoercion = /(urgent|immediately|24 hours|48 hours|suspended|locked|terminated|legal action|deactivated|permanent closure|final notice)/i.test(combined);
      const hasCredentialHarvest = /(enter|confirm|verify|submit|provide).{0,25}(password|pin|otp|ssn|card|credentials)/i.test(combined);
      if (
        emailMode &&
        allUrlsTrusted &&
        !hasSuspiciousUrl &&
        !hasAiOrPageThreat &&
        !hasCoercion &&
        !hasCredentialHarvest &&
        modelProb < 0.75
      ) {
        finalScore = Math.min(finalScore, Math.max(0, textResult.thresholds.suspicious - 0.06));
        guardApplied = "trusted_domain_reset";
      }
      // Defensive IT security advisories with zero links, zero coercion, and zero threat signals.
      const isDefensiveAdvisory =
        /(never|do not|don't|don’t)\s+(?:ever\s+)?(?:to\s+)?(share|give|send|disclose)\s+(?:your\s+)?(?:password|otp|pin|code|recovery phrase|seed phrase|credentials)/i.test(
          combined
        );
      if (
        emailMode &&
        contentUrls.length === 0 &&
        !hasSuspiciousUrl &&
        !hasAiOrPageThreat &&
        !hasCoercion &&
        isDefensiveAdvisory &&
        modelProb < 0.85
      ) {
        finalScore = Math.min(finalScore, Math.max(0, textResult.thresholds.suspicious - 0.06));
        guardApplied = "defensive_security_advisory";
      }
      // AUDIT-07: Passive, zero-URL, zero-threat, zero-action "no action required" notices.
      const isNoActionNotice =
        /\bno\s+(?:further\s+|immediate\s+|payment\s+)?action\s+(?:is\s+)?(?:required|needed|necessary)\b/i.test(
          combined
        );
      const hasActionRequest =
        /(click|reply|call\s+(?:us|our|\+?\d)|send|wire|transfer|pay|update|verify|confirm|reset|enter|submit|download|open\s+the\s+attach)/i.test(
          combined
        );
      if (
        emailMode &&
        contentUrls.length === 0 &&
        !hasSuspiciousUrl &&
        !hasAiOrPageThreat &&
        !hasCoercion &&
        !hasCredentialHarvest &&
        !hasActionRequest &&
        isNoActionNotice &&
        modelProb < 0.98
      ) {
        finalScore = Math.min(finalScore, Math.max(0, textResult.thresholds.suspicious - 0.06));
        guardApplied = "no_action_notice";
      }
      reasons.push(...textResult.reasons);
      for (const signal of extra) {
        reasons.push({
          category: signal.category || "page",
          label: signal.label,
          detail: signal.detail,
          weight: signal.weight,
        });
      }
    }

    const phishingCut = textResult.thresholds.phishing;
    const suspiciousCut = textResult.thresholds.suspicious;
    let verdict = "legitimate";
    if (finalScore >= phishingCut) verdict = "phishing";
    else if (finalScore >= suspiciousCut) verdict = "suspicious";

    const loginUrlCodes = new Set(["brand", "punycode", "tld"]);
    for (const info of urlInfos) {
      for (const flag of info.flags) {
        if (loginMode && !loginUrlCodes.has(flag.code)) continue;
        reasons.push({
          category: "url",
          label: flag.label,
          detail: "Structural URL signal; the link was not opened.",
          weight: flag.points,
        });
      }
    }
    const unique = dedupeReasons(reasons)
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 10);
    const top = unique.length ? unique[0].weight : 1;
    unique.forEach((reason) => {
      reason.strength = Math.round((100 * reason.weight) / Math.max(top, 0.01));
    });

    return {
      verdict,
      risk_score: Math.round(finalScore * 100),
      confidence: Math.round(Math.max(finalScore, 1 - finalScore) * 100),
      model: {
        available: true,
        probability: Math.round(textResult.model.probability * 10000) / 10000,
        weight: modelWeight,
        threshold: Math.round(phishingCut * 10000) / 10000,
        error: null,
      },
      rules: {
        score: Math.round(ruleScore * 10000) / 10000,
        points: Math.round(rulePoints * 100) / 100,
        weight: ruleWeight,
      },
      reasons: unique,
      urls: urlInfos.map((info) => ({
        url: info.url,
        defanged: info.defanged,
        host: info.host,
        risk: Math.round(Math.min(1, info.points / 8) * 100),
        flags: info.flags,
      })),
      highlights: textResult.highlights,
      stats: {
        characters: textResult.stats.characters,
        words: textResult.stats.words,
        sentences: textResult.stats.sentences,
        links: urlInfos.length,
        forms: forms.length,
        password_forms: forms.filter((form) => form.hasPassword).length,
      },
      thresholds: {
        phishing: Math.round(phishingCut * 10000) / 10000,
        suspicious: Math.round(suspiciousCut * 10000) / 10000,
      },
      url_risk: Math.round(urlRiskScore * 100),
      page_risk: Math.round(structuralScore * 100),
      scheme_category: pageUrlInfo ? pageUrlInfo.scheme_category : "unknown",
      valid_url: pageUrlInfo ? pageUrlInfo.valid : true,
      guard_applied: guardApplied,
      sender_auth: senderAnalysis.status,
      mode: emailMode ? "email" : loginMode ? "login" : "page",
      hostname: host,
    };
  }

  root.PhishinGAN = {
    VERSION,
    loadModel,
    setModel,
    scoreText,
    scanText,
    scanPage,
    extractUrls,
    analyzeUrl,
    extractFeatures,
    ruleSignals,
    advancedAiSignals,
    promptInjectionSignals,
    analyzeSenderHeaders,
    safePercentDecode,
    defang,
    isEmailHost,
    registrableDomain,
    get model() {
      return MODEL;
    },
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
