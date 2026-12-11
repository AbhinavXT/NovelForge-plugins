// Wuxiaworld: official translations. Only chapters the site marks as free are
// listed; chapters that need Karma, a VIP plan or a sponsor plan are left out,
// and a locked chapter that is opened anyway fails instead of showing a teaser.
//
//   novel catalog   GET  /api/novels                  (JSON, all novels in one reply)
//   search          GET  /api/novels/search?query=    (JSON)
//   chapter list    POST api2.wuxiaworld.com/wuxiaworld.api.v2.Chapters/GetChapterList
//                        (gRPC-web text: base64 protobuf, decoded here; the same call
//                        the site's own reader makes). Each chapter carries an isFree flag.
//   chapter text    GET  /novel/<slug>/<chapter-slug>  (server-rendered for free chapters)

var SITE = "https://www.wuxiaworld.com";
var GRPC = "https://api2.wuxiaworld.com/wuxiaworld.api.v2.Chapters/GetChapterList";
var PAGE_SIZE = 20;

// Site address (mirror pattern): library ids and URLs stay on SITE; fetches use the address from
// settings and links read back from the mirror are mapped to SITE again.
function base() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
function host(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(SITE) === 0 ? b + u.slice(SITE.length) : u; }

var HEADERS = {
  "User-Agent": "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
  "Accept-Language": "en-US,en;q=0.5"
};

function getJson(url) {
  var h = { "User-Agent": HEADERS["User-Agent"], "Accept": "application/json" };
  return JSON.parse(fetchText(host(url), { headers: h }));
}

function plain(html) {
  if (!html) return "";
  var withBreaks = String(html).replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n\n");
  return parseHtml("<div>" + withBreaks + "</div>").wholeText().replace(/\n{3,}/g, "\n\n").trim();
}

function novelItem(n) {
  return {
    name: n.name,
    url: SITE + "/novel/" + n.slug,
    cover: n.coverUrl || null,
    author: n.authorName || null,
    summary: plain(n.synopsis)
  };
}

// ---- gRPC-web text decoding ----------------------------------------------

var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function b64ToBytes(s) {
  var out = [], buf = 0, bits = 0;
  for (var i = 0; i < s.length; i++) {
    var c = s.charAt(i);
    if (c === "=") break;
    var v = B64.indexOf(c);
    if (v < 0) continue;
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 0xff); buf &= (1 << bits) - 1; }
  }
  return out;
}

function bytesToB64(bytes) {
  var out = "";
  for (var i = 0; i < bytes.length; i += 3) {
    var a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64.charAt(a >> 2) + B64.charAt(((a & 3) << 4) | (b >> 4)) +
      (i + 1 < bytes.length ? B64.charAt(((b & 15) << 2) | (c >> 6)) : "=") +
      (i + 2 < bytes.length ? B64.charAt(c & 63) : "=");
  }
  return out;
}

function utf8(bytes, from, to) {
  var s = "";
  for (var i = from; i < to;) {
    var c = bytes[i++];
    if (c < 0x80) s += String.fromCharCode(c);
    else if (c < 0xe0) s += String.fromCharCode(((c & 31) << 6) | (bytes[i++] & 63));
    else if (c < 0xf0) { s += String.fromCharCode(((c & 15) << 12) | ((bytes[i] & 63) << 6) | (bytes[i + 1] & 63)); i += 2; }
    else {
      var cp = ((c & 7) << 18) | ((bytes[i] & 63) << 12) | ((bytes[i + 1] & 63) << 6) | (bytes[i + 2] & 63);
      i += 3;
      cp -= 0x10000;
      s += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 1023));
    }
  }
  return s;
}

/** Reads one protobuf message into { field: [values] }; length-delimited values stay as [start, end]. */
function readMessage(b, from, to) {
  var m = {}, i = from;
  function varint() {
    var r = 0, mul = 1, c;
    do { c = b[i++]; r += (c & 0x7f) * mul; mul *= 128; } while (c & 0x80);
    return r;
  }
  while (i < to) {
    var tag = varint(), f = Math.floor(tag / 8), w = tag % 8, v;
    if (w === 0) v = varint();
    else if (w === 2) { var l = varint(); v = [i, i + l]; i += l; }
    else if (w === 5) { v = null; i += 4; }
    else if (w === 1) { v = null; i += 8; }
    else throw new Error("bad protobuf wire type " + w);
    (m[f] = m[f] || []).push(v);
  }
  return m;
}

function chapterListRequest(novelId) {
  var msg = [0x08], n = novelId;
  do { var c = n & 0x7f; n = Math.floor(n / 128); msg.push(n ? c | 0x80 : c); } while (n);
  var frame = [0, 0, 0, 0, msg.length].concat(msg);
  return bytesToB64(frame);
}

/** Free chapters of a novel, in reading order. */
function freeChapters(novelId, slug) {
  var r = fetch(GRPC, {
    method: "POST",
    headers: {
      "User-Agent": HEADERS["User-Agent"],
      "Content-Type": "application/grpc-web-text",
      "Accept": "application/grpc-web-text",
      "X-Grpc-Web": "1",
      "Origin": SITE,
      "Referer": SITE + "/novel/" + slug
    },
    body: chapterListRequest(novelId)
  });
  if (!r.ok) throw new Error("Chapter list failed: HTTP " + r.status);
  var b = b64ToBytes(r.text());
  var chapters = [];
  var pos = 0;
  while (pos + 5 <= b.length) {
    var flag = b[pos], len = b[pos + 1] * 16777216 + b[pos + 2] * 65536 + b[pos + 3] * 256 + b[pos + 4];
    var start = pos + 5, end = start + len;
    pos = end;
    if (flag & 0x80) continue; // trailers
    var top = readMessage(b, start, end);
    (top[1] || []).forEach(function (g) {
      var group = readMessage(b, g[0], g[1]);
      var gt = group[2] ? utf8(b, group[2][0][0], group[2][0][1]) : "";
      (group[6] || []).forEach(function (c) {
        var ch = readMessage(b, c[0], c[1]);
        if (!ch[2] || !ch[3]) return;
        var pricing = ch[20] ? readMessage(b, ch[20][0][0], ch[20][0][1]) : null;
        if (!pricing || !pricing[1] || pricing[1][0] !== 1) return; // not marked free: locked
        if (ch[7] && ch[7][0] === 0) return;          // not visible
        var name = utf8(b, ch[2][0][0], ch[2][0][1]);
        var cslug = utf8(b, ch[3][0][0], ch[3][0][1]);
        chapters.push({ name: name, url: SITE + "/novel/" + slug + "/" + cslug, number: chapters.length + 1, group: gt });
      });
    });
  }
  return chapters;
}

// ---------------------------------------------------------------------------

function catalog() {
  var items = getJson(SITE + "/api/novels").items || [];
  return items.filter(function (n) { return n.visible !== false && n.slug; });
}

function slugOf(url) {
  var m = /\/novel\/([^\/?#]+)/.exec(String(url));
  return m ? m[1] : String(url);
}

function uniqueTrimmed(list) {
  var out = [];
  list.forEach(function (g) { g = String(g == null ? "" : g).replace(/\s+/g, " ").trim(); if (g && out.indexOf(g) < 0) out.push(g); });
  return out;
}

module.exports = {
  id: "wuxiaworld",
  name: "Wuxiaworld",
  version: "1.0.1",
  site: SITE,
  api: 2,
  lang: "en",
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of Wuxiaworld if it moves to a new domain (default https://www.wuxiaworld.com). Your library is kept." }
  ],
  rateLimitMs: 400,

  popularNovels: function (page) {
    var all = catalog();
    // Most reviewed first; the API has no ranking of its own.
    all.sort(function (a, b) { return (b.reviewCount || 0) - (a.reviewCount || 0); });
    return all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(novelItem);
  },

  searchNovels: function (query, page) {
    if (page > 1) return [];
    var res = getJson(SITE + "/api/novels/search?query=" + encodeURIComponent(query));
    return (res.items || []).filter(function (n) { return n.slug; }).map(novelItem);
  },

  parseNovel: function (url) {
    var slug = slugOf(url);
    var found = null;
    catalog().forEach(function (n) { if (n.slug === slug) found = n; });
    if (!found) {
      // Not in the catalog list (it only carries part of the library): the search API knows it.
      var res = getJson(SITE + "/api/novels/search?query=" + encodeURIComponent(slug.replace(/-/g, " ")));
      (res.items || []).forEach(function (n) {
        if (n.slug === slug) found = { id: parseInt(n.id, 10), name: n.name, slug: n.slug, coverUrl: n.coverUrl, synopsis: n.synopsis,
          active: String(n.status) === "0" && (n.tags || []).indexOf("Completed") < 0 };
      });
    }
    if (!found) throw new Error("Novel not found: " + slug);
    // The catalog list leaves genres empty; the search API fills them in.
    var genres = found.genres || [];
    if (!genres.length) {
      var hit = (getJson(SITE + "/api/novels/search?query=" + encodeURIComponent(slug.replace(/-/g, " "))).items || []).filter(function (n) { return n.slug === slug; })[0];
      genres = (hit && hit.genres) || [];
    }
    var chapters = freeChapters(found.id, slug);
    return {
      name: found.name,
      cover: found.coverUrl || null,
      author: found.authorName || null,
      summary: plain(found.synopsis),
      status: found.active ? "Ongoing" : "Completed",
      genres: uniqueTrimmed(genres),
      chapters: chapters.map(function (c) { return { name: c.name, url: c.url, number: c.number }; })
    };
  },

  parseChapter: function (url) {
    var html = fetchText(host(url), { headers: HEADERS });
    // Locked chapters still render a short teaser; the page's structured data says so.
    if (/"isAccessibleForFree"\s*:\s*false/.test(html)) throw new Error("This chapter is locked (Wuxiaworld free chapters only).");
    var doc = parseHtml(html, host(url));
    var body = doc.selectFirst(".chapter-content .chapter-body") || doc.selectFirst(".chapter-body");
    if (!body) throw new Error("This chapter is locked or could not be read (Wuxiaworld free chapters only).");
    body.select("script, style, .ad, [class*=ad-]").forEach(function (n) { n.remove(); });
    var out = [];
    body.select("p").forEach(function (p) {
      var t = p.text().trim();
      if (!t) return;
      if (/^(Previous|Next) Chapter$/i.test(t)) return;
      out.push(t);
    });
    if (out.length === 0) throw new Error("This chapter is locked or empty.");
    return paragraphsToHtml(out);
  }
};
