// Rage Scans (https://ragescans.com), MangaThemesia theme.
// Generated from templates/mangathemesia.js; edit the template, then regenerate
// (node templates/mangathemesia-gen.js). Per-site settings are the SITE_CONFIG block below.
// MangaThemesia template (WordPress "MangaThemesia" / Themesia reader theme), manga, manhwa and manhua.
// Needs NovelForge plugin API 3 (manga sources). It reads HTML only:
//   - catalog: {CATALOG_PATH}?page=N&order=..   (a div.bsx card per series; filters: status, type)
//   - search: /page/N/?s=..                      (same cards)
//   - details: the series page; chapters are all inline in #chapterlist (newest first, reversed here)
//   - chapter pages: the JSON that the theme's reader embeds in ts_reader.run({...}); falls back to the
//     images in #readerarea.
// Locked or premium chapters are skipped, never bypassed. Everything site-specific is in SITE_CONFIG.

// SITE_CONFIG_BEGIN
var SITE_CONFIG = {
  id: "ragescans",
  name: "Rage Scans",
  site: "https://ragescans.com",
  lang: "en",
  catalogPath: "/manga/",
  nsfw: false,
  rateLimitMs: 800,
  version: "1.0.0",
  browserFetch: true
};
// SITE_CONFIG_END

var SITE = SITE_CONFIG.site;

// Site address (mirror pattern): library URLs stay on SITE; fetches use the address from settings and
// links read back from the mirror are mapped to SITE again.
function siteBase() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
function host(url) { var b = siteBase(), u = String(url); return b !== SITE && u.indexOf(SITE) === 0 ? b + u.slice(SITE.length) : u; }
function canon(url) { var b = siteBase(), u = String(url); return b !== SITE && u.indexOf(b) === 0 ? SITE + u.slice(b.length) : u; }
var UA = { "User-Agent": "NovelForge" };

var ORDERS = [["Popular", "popular"], ["Latest update", "update"], ["Newest", "latest"], ["A-Z", "title"], ["Z-A", "titlereverse"]];
var TYPES = [["Manga", "manga"], ["Manhwa", "manhwa"], ["Manhua", "manhua"], ["Comic", "comic"]];
var STATUSES = [["Ongoing", "ongoing"], ["Completed", "completed"], ["Hiatus", "hiatus"]];

function opts(list) { return list.map(function (p) { return { label: p[0], value: p[1] }; }); }
function clean(s) { return String(s || "").replace(/\s+/g, " ").trim(); }
function enc(s) { return encodeURIComponent(s); }

function getDoc(url, soft) {
  var res = fetch(host(url), { headers: UA });
  if (soft && res.status === 404) return null; // past the last page
  if (!res.ok) throw new Error(SITE_CONFIG.name + " HTTP " + res.status + " for " + url);
  return parseHtml(res.text(), host(url));
}

// ---- listing cards ----------------------------------------------------------

function imgUrl(img) {
  if (!img) return null;
  var u = img.absUrl("data-src") || img.absUrl("data-lazy-src") || img.absUrl("src");
  return u && !/^data:/i.test(u) ? u : null;
}

function cards(doc) {
  var out = [], seen = {};
  doc.select(".bsx").forEach(function (c) {
    var a = c.selectFirst("a[href]");
    if (!a) return;
    var url = canon(a.absUrl("href"));
    if (!url || seen[url]) return;
    var tt = c.selectFirst(".tt");
    var name = clean(a.attr("title") || (tt ? tt.text() : ""));
    if (!name) return;
    seen[url] = true;
    out.push({ name: name, url: url, cover: imgUrl(c.selectFirst("img")) });
  });
  return out;
}

function list(page, f) {
  f = f || {};
  var q = "?page=" + page + "&order=" + enc(f.order || "popular");
  if (f.status) q += "&status=" + enc(f.status);
  if (f.type) q += "&type=" + enc(f.type);
  var doc = getDoc(SITE + SITE_CONFIG.catalogPath + q, true);
  return doc ? cards(doc) : [];
}

// ---- details ----------------------------------------------------------------

// Series facts come as a table (.infotable), as .imptdt rows or as .fmed rows depending on the skin.
function fact(doc, label) {
  var l = label.toLowerCase(), i, t;
  var rows = doc.select(".infotable tr");
  for (i = 0; i < rows.length; i++) {
    var tds = rows[i].select("td");
    if (tds.length >= 2 && clean(tds[0].text()).toLowerCase() === l) return clean(tds[1].text());
  }
  rows = doc.select(".imptdt, .fmed, .spe span");
  for (i = 0; i < rows.length; i++) {
    t = clean(rows[i].text());
    if (t.toLowerCase().indexOf(l) === 0) return t.substring(label.length).replace(/^\s*:?\s*/, "").trim();
  }
  return "";
}

function isLocked(li) {
  var cls = (li.attr("class") || "").toLowerCase();
  if (/lock|premium|coin/.test(cls)) return true;
  if (SITE_CONFIG.lockedSelector && li.selectFirst(SITE_CONFIG.lockedSelector)) return true;
  return !!li.selectFirst(".fa-lock, .lock, .premium, [class*=chapter-lock], [class*=lock-icon]");
}

function cleanGenres(list) {
  var out = [];
  list.forEach(function (g) { g = clean(g); if (g && out.indexOf(g) < 0) out.push(g); });
  return out;
}

// The balanced {...} object starting at index i of text (string-aware), or null.
function jsonObject(text, i) {
  if (i < 0) return null;
  var depth = 0, inStr = false;
  for (var k = i; k < text.length; k++) {
    var ch = text.charAt(k);
    if (inStr) {
      if (ch === "\\") k++;
      else if (ch === '"') inStr = false;
    } else if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return text.substring(i, k + 1);
  }
  return null;
}

// ---- exports ----------------------------------------------------------------

module.exports = {
  id: SITE_CONFIG.id,
  name: SITE_CONFIG.name,
  version: SITE_CONFIG.version || "1.1.0",
  site: SITE,
  lang: SITE_CONFIG.lang || "en",
  api: 3,
  contentType: "manga",
  nsfw: !!SITE_CONFIG.nsfw,
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of " + SITE_CONFIG.name + " if it moves to a new domain (default " + SITE + "). Your library is kept." }
  ],
  rateLimitMs: SITE_CONFIG.rateLimitMs || 600,

  filters: {
    categories: [{ label: "Any type", value: "" }].concat(opts(TYPES)),
    orderBys: opts(ORDERS),
    tags: [{ label: "Any status", value: "" }].concat(opts(STATUSES.map(function (s) { return ["Status: " + s[0], s[1]]; })))
  },

  browseNovels: function (page, f) {
    f = f || {};
    return list(page, { order: f.orderBy || "popular", type: f.category || "", status: f.tag || "" });
  },

  popularNovels: function (page) { return list(page, { order: "popular" }); },

  searchNovels: function (query, page) {
    var path = page > 1 ? "/page/" + page + "/" : "/";
    var doc = getDoc(SITE + path + "?s=" + enc(query), true);
    return doc ? cards(doc) : [];
  },

  parseNovel: function (url) {
    var doc = getDoc(url);
    var h1 = doc.selectFirst("h1.entry-title");
    if (!h1) throw new Error("Not a " + SITE_CONFIG.name + " series page: " + url);
    var desc = doc.selectFirst(".entry-content[itemprop=description]") || doc.selectFirst("[itemprop=description]");
    var genres = cleanGenres(doc.select(".seriestugenre a, .mgen a").map(function (a) { return a.text(); }));
    var author = [fact(doc, "Author"), fact(doc, "Artist")].filter(function (x, i, a) { return x && x !== "-" && a.indexOf(x) === i; });
    var status = fact(doc, "Status").toLowerCase();
    var summary = desc ? clean(desc.select("p").map(function (p) { return clean(p.text()); }).filter(function (x) { return x; }).join("\n\n") || desc.text()) : "";

    var chapters = [];
    doc.select("#chapterlist li").forEach(function (li) {
      var a = li.selectFirst("a[href]");
      if (!a || !a.absUrl("href") || isLocked(li)) return;
      var num = li.selectFirst(".chapternum");
      var n = parseFloat(li.attr("data-num"));
      var ch = { name: clean(num ? num.text() : a.text()) || ("Chapter " + li.attr("data-num")), url: canon(a.absUrl("href")) };
      if (!isNaN(n)) ch.number = n;
      chapters.push(ch);
    });
    chapters.reverse(); // the site lists newest first; the app wants oldest first
    var seenCh = {};
    chapters = chapters.filter(function (c) { if (seenCh[c.url]) return false; seenCh[c.url] = true; return true; });
    if (chapters.length && chapters.every(function (c) { return typeof c.number === "number"; })) {
      chapters = chapters.map(function (c, i) { return { c: c, i: i }; })
        .sort(function (a, b) { return a.c.number - b.c.number || a.i - b.i; })
        .map(function (x) { return x.c; });
    }

    return {
      name: clean(h1.text()),
      cover: imgUrl(doc.selectFirst(".thumb img")),
      author: author.join(", "),
      summary: summary + (genres.length ? "\n\nGenres: " + genres.join(", ") : ""),
      genres: genres,
      status: /ongoing/.test(status) ? "Ongoing" : /complete/.test(status) ? "Completed" : /hiatus/.test(status) ? "Hiatus"
        : /cancel|drop/.test(status) ? "Dropped" : "Unknown",
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var res = fetch(host(url), { headers: UA });
    if (!res.ok) throw new Error(SITE_CONFIG.name + " HTTP " + res.status + " for " + url);
    var html = res.text();
    var pages = [];
    function add(u) {
      u = String(u || "").replace(/\\\//g, "/").trim();
      if (/^https?:\/\//i.test(u) && !/\.gif(\?|#|$)/i.test(u) && !/\/(banners?|ads?|advert\w*)\//i.test(u) && pages.indexOf(u) < 0) pages.push(u);
    }

    // 1. ts_reader.run({... "sources":[{"source":"Server 1","images":[...]}] ...})
    var at = html.indexOf("ts_reader.run(");
    if (at >= 0) {
      var obj = jsonObject(html, html.indexOf("{", at));
      var data = null;
      try { data = obj ? JSON.parse(obj) : null; } catch (e) { data = null; }
      var src = data && data.sources && data.sources[0];
      if (src && src.images) src.images.forEach(add);
    }
    // 2. plain images in the reader area (lazy attributes first)
    if (!pages.length) {
      var doc = parseHtml(html, host(url));
      doc.select("#readerarea img").forEach(function (img) {
        add(img.absUrl("data-src") || img.absUrl("data-lazy-src") || img.absUrl("src"));
      });
    }
    if (!pages.length) throw new Error(SITE_CONFIG.name + " returned no pages for this chapter");
    return { headers: { "User-Agent": "NovelForge", "Referer": siteBase() + "/" }, pages: pages };
  }
};

// Sites that only open in a real browser set browserFetch in SITE_CONFIG: the app then starts the
// "Load through browser" setting on for the source (the user can still turn it off).
if (SITE_CONFIG.browserFetch) module.exports.browserFetch = true;
