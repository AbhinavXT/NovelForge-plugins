// Manhuagui (https://www.manhuagui.com), Chinese (simplified) manga aggregator. Needs NovelForge plugin API 3.
//
// Lists, search and the series page are plain HTML on the desktop site. A chapter page ships its image
// list as a packed (Dean Edwards "p,a,c,k,e,d") script whose dictionary is LZString-compressed base64;
// this plugin unpacks that data itself in pure JS, never running the site's code. The result gives a path,
// file names and a short-lived token pair (sl.e / sl.m); images are on i.hamreus.com and need a Referer.
//
// The site asks crawlers for Crawl-delay: 10, so rateLimitMs is 10000 (the maximum). It redirects mobile
// User-Agents to a different site (m.manhuagui.com), so the desktop pages are requested with a desktop UA.
//
// Limits: series flagged adult by the site keep their chapter list inside an encoded form field and
// are not supported (they open with no chapters). Chapter titles are in Chinese.

var SITE = "https://www.manhuagui.com";
var IMG_HOST = "https://i.hamreus.com";
var DESKTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

function siteBase() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
function host(url) { var b = siteBase(), u = String(url); return b !== SITE && u.indexOf(SITE) === 0 ? b + u.slice(SITE.length) : u; }
function canon(url) { var b = siteBase(), u = String(url); return b !== SITE && u.indexOf(b) === 0 ? SITE + u.slice(b.length) : u; }
function headers() { return { "User-Agent": DESKTOP_UA, "Referer": siteBase() + "/" }; }
function html(url) { return fetchHtml(host(url), { headers: headers() }); }

var CATEGORIES = [
  { label: "Popular", value: "list/view" },
  { label: "Latest updates", value: "list/update" },
  { label: "Japan: popular", value: "list/japan/view" },
  { label: "Japan: latest", value: "list/japan/update" },
  { label: "Korea: popular", value: "list/korea/view" },
  { label: "Hong Kong and Taiwan: popular", value: "list/hongkong/view" },
  { label: "China: popular", value: "list/china/view" },
  { label: "Europe and America: popular", value: "list/europe/view" },
  { label: "Other: popular", value: "list/other/view" }
];

function seriesUrl(href) {
  var m = /\/comic\/(\d+)\//.exec(String(href));
  return m ? SITE + "/comic/" + m[1] + "/" : null;
}

function coverOf(img) {
  if (!img) return null;
  var u = img.attr("src") || "";
  if (u.indexOf("//") === 0) u = "https:" + u;
  return /^https?:/i.test(u) ? u : null;
}

function listCards(doc) {
  var out = [], seen = {};
  doc.select("#contList li, .book-result li").forEach(function (li) {
    var a = li.selectFirst("a.bcover");
    if (!a) return;
    var url = seriesUrl(a.attr("href"));
    var name = a.attr("title") || "";
    if (!url || !name || seen[url]) return;
    seen[url] = true;
    out.push({ name: name.trim(), url: url, cover: coverOf(a.selectFirst("img")) });
  });
  return out;
}

// --- LZString.decompressFromBase64 (the data is not secret, only compressed) ---
var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
function lzDecompress(input) {
  var length = input.length;
  var rev = {};
  for (var q = 0; q < B64.length; q++) rev[B64.charAt(q)] = q;
  var pos = 0, val = rev[input.charAt(0)], mask = 32, bits;
  var reset = 32;
  function readBits(n) {
    var r = 0, power = 1, maxp = Math.pow(2, n);
    while (power !== maxp) {
      bits = val & mask;
      mask >>= 1;
      if (mask === 0) { mask = reset; pos++; val = pos < length ? rev[input.charAt(pos)] : 0; }
      r |= (bits > 0 ? 1 : 0) * power;
      power <<= 1;
    }
    return r;
  }
  var dict = [0, 1, 2], enlargeIn = 4, dictSize = 4, numBits = 3, entry, result = [], w, c, i;
  var next = readBits(2);
  if (next === 0) c = String.fromCharCode(readBits(8));
  else if (next === 1) c = String.fromCharCode(readBits(16));
  else return "";
  dict[3] = c;
  w = c;
  result.push(c);
  while (true) {
    if (pos > length) return "";
    var cc = readBits(numBits);
    if (cc === 0) { dict[dictSize++] = String.fromCharCode(readBits(8)); cc = dictSize - 1; enlargeIn--; }
    else if (cc === 1) { dict[dictSize++] = String.fromCharCode(readBits(16)); cc = dictSize - 1; enlargeIn--; }
    else if (cc === 2) return result.join("");
    if (enlargeIn === 0) { enlargeIn = Math.pow(2, numBits); numBits++; }
    if (dict[cc] !== undefined) entry = dict[cc];
    else if (cc === dictSize) entry = w + w.charAt(0);
    else return "";
    result.push(entry);
    dict[dictSize++] = w + entry.charAt(0);
    enlargeIn--;
    w = entry;
    if (enlargeIn === 0) { enlargeIn = Math.pow(2, numBits); numBits++; }
  }
}

function enc(p) {
  try { return encodeURI(decodeURI(p)); } catch (e) { return encodeURI(p); }
}

function baseN(c, a) {
  return (c < a ? "" : baseN(Math.floor(c / a), a)) + ((c = c % a) > 35 ? String.fromCharCode(c + 29) : c.toString(36));
}

// Unpacks `eval(function(p,a,c,k,e,d){...}('PAYLOAD',a,c,'dict'.split('|'),0,{}))` without evaluating it.
function unpack(src) {
  var m = /\}\('([\s\S]*)',(\d+),(\d+),'([A-Za-z0-9+\/=]+)'\[/.exec(src);
  if (!m) throw new Error("Unrecognised chapter data format.");
  var payload = m[1].replace(/\\\\/g, "\\").replace(/\\'/g, "'");
  var a = parseInt(m[2], 10), c = parseInt(m[3], 10);
  var k = lzDecompress(m[4]).split("|");
  var d = {};
  while (c--) d[baseN(c, a)] = k[c] || baseN(c, a);
  return payload.replace(/\b\w+\b/g, function (t) { return d[t] !== undefined ? d[t] : t; });
}

module.exports = {
  id: "manhuagui",
  name: "Manhuagui",
  version: "1.0.0",
  site: SITE,
  lang: "zh",
  api: 3,
  contentType: "manga",
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of the Manhuagui website if it moves to a new domain (default https://www.manhuagui.com). Your library is kept. Images are served from i.hamreus.com." }
  ],
  rateLimitMs: 10000,

  filters: { categories: CATEGORIES },

  popularNovels: function (page) {
    return listCards(html(SITE + "/list/view_p" + page + ".html"));
  },

  browseNovels: function (page, f) {
    var c = String((f && f.category) || "list/view");
    return listCards(html(SITE + "/" + c + "_p" + page + ".html"));
  },

  searchNovels: function (query, page) {
    var q = encodeURIComponent(query);
    return listCards(html(SITE + "/s/" + q + (page > 1 ? "_p" + page : "") + ".html"));
  },

  parseNovel: function (url) {
    var u = seriesUrl(url);
    if (!u) throw new Error("not a Manhuagui series URL: " + url);
    var doc = html(u);
    var title = doc.selectFirst(".book-title h1");
    var cover = doc.selectFirst(".book-cover img");
    var intro = doc.selectFirst("#intro-all");
    var authors = [], genres = [], status = "Unknown";
    doc.select("ul.detail-list li span").forEach(function (sp) {
      var label = sp.selectFirst("strong");
      var l = label ? label.text() : "";
      if (l.indexOf("漫画作者") === 0) sp.select("a").forEach(function (a) { authors.push(a.text().trim()); });
      else if (l.indexOf("漫画剧情") === 0) sp.select("a").forEach(function (a) { genres.push(a.text().trim()); });
      else if (l.indexOf("漫画状态") === 0) {
        var t = sp.text();
        status = t.indexOf("已完结") >= 0 ? "Completed" : t.indexOf("连载中") >= 0 ? "Ongoing" : "Unknown";
      }
    });
    var chapters = [], seen = {};
    doc.select("div.chapter-list").forEach(function (box) {
      var rows = [];
      box.select("ul li a").forEach(function (a) { rows.push(a); });
      rows.reverse();
      rows.forEach(function (a) {
        var href = a.attr("href") || "";
        var m = /\/comic\/(\d+)\/(\d+)\.html/.exec(href);
        if (!m || seen[m[2]]) return;
        seen[m[2]] = true;
        var name = (a.attr("title") || a.text() || "").trim();
        var n = /第\s*(\d+(?:\.\d+)?)\s*[话話回卷]/.exec(name);
        chapters.push({
          name: name,
          url: SITE + "/comic/" + m[1] + "/" + m[2] + ".html",
          number: n ? parseFloat(n[1]) : chapters.length + 1
        });
      });
    });
    return {
      name: title ? title.text().trim() : "",
      cover: coverOf(cover),
      author: authors.join(", "),
      summary: intro ? intro.text().trim() : "",
      status: status,
      genres: genres,
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var r = fetch(host(String(url)), { headers: headers() });
    if (!r.ok) throw new Error("Chapter page answered HTTP " + r.status);
    var text = r.text();
    var i = text.indexOf("}('");
    var start = text.lastIndexOf("function(p,a,c,k,e,d)", i);
    if (start < 0 || i < 0) throw new Error("This chapter has no readable image data (it may be hidden or removed).");
    var end = text.indexOf("</script>", i);
    var data = unpack(text.slice(start, end));
    var j = /imgData\((\{[\s\S]*\})\)/.exec(data);
    if (!j) throw new Error("Unrecognised chapter data.");
    var info = JSON.parse(j[1]);
    var files = info.files || [];
    var sl = info.sl || {};
    var q = sl.e ? "?e=" + sl.e + "&m=" + sl.m : "";
    var pages = files.map(function (f) { return IMG_HOST + enc(info.path + f) + q; });
    if (!pages.length) throw new Error("This chapter has no pages.");
    return { headers: { "Referer": SITE + "/" }, pages: pages };
  }
};
