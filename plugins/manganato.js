// Manganato (https://www.manganato.gg), HTML pages plus the site's own chapter-list JSON
// (/api/manga/<slug>/chapters). MangaKakalot, Natomanga, Nelomanga and MangaBats are the same site
// (same slugs, same chapter API; checked 2026-12-15), so they are mirrors here, not separate plugins.
// Needs NovelForge plugin API 3 (manga sources).
//
// Notes: page images (img-r1.2xstorage.com and friends) answer 403 without a Referer, so
// parseChapter returns the site as Referer. Search is behind a Cloudflare challenge on some
// networks (the app solves it on device). Only free chapters exist on the site; nothing is
// skipped. The site is the single constant below: it changes domain from time to time.

var SITE = "https://www.manganato.gg";

var MIRRORS = [
  ["Manganato", SITE], ["MangaKakalot", "https://www.mangakakalot.gg"], ["Natomanga", "https://www.natomanga.com"],
  ["Nelomanga", "https://www.nelomanga.net"], ["MangaBats", "https://www.mangabats.com"]
];

// Site address (mirror pattern): library URLs stay on SITE; fetches use the chosen mirror (or a custom
// address, which wins when set) and links read back from the mirror are mapped to SITE again.
function base() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d || d === SITE) {
    var m = String(prefs.get("mirror", SITE) || "");
    for (var i = 0; i < MIRRORS.length; i++) if (MIRRORS[i][1] === m) return m;
    return SITE;
  }
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
function host(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(SITE) === 0 ? b + u.slice(SITE.length) : u; }
function canon(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(b) === 0 ? SITE + u.slice(b.length) : u; }
var UA = { "User-Agent": "NovelForge" };

var GENRES = [
  ["Action", "action"], ["Adventure", "adventure"], ["Comedy", "comedy"], ["Drama", "drama"],
  ["Fantasy", "fantasy"], ["Historical", "historical"], ["Horror", "horror"], ["Isekai", "isekai"],
  ["Josei", "josei"], ["Martial Arts", "martial-arts"], ["Mecha", "mecha"], ["Mystery", "mystery"],
  ["Psychological", "psychological"], ["Reincarnation", "reincarnation"], ["Romance", "romance"],
  ["School Life", "school-life"], ["Sci-fi", "sci-fi"], ["Seinen", "seinen"], ["Shoujo", "shoujo"],
  ["Shounen", "shounen"], ["Slice of Life", "slice-of-life"], ["Sports", "sports"],
  ["Supernatural", "supernatural"], ["Tragedy", "tragedy"], ["Webtoons", "webtoons"],
  ["Manhwa", "manhwa"], ["Manhua", "manhua"], ["Full Color", "full-color"], ["Long Strip", "long-strip"]
];

function clean(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }

// One list entry from a ".list-comic-item-wrap" style block.
function item(el) {
  var a = el.selectFirst("h3 a") || el.selectFirst("a[href*='/manga/']");
  if (!a) return null;
  var href = canon(a.absUrl("href"));
  if (!href || href.indexOf("/manga/") < 0) return null;
  var img = el.selectFirst("img");
  var cover = img ? (img.absUrl("data-src") || img.absUrl("src")) : null;
  var name = clean(a.attr("title") || a.text());
  if (!name) return null;
  var it = { name: name, url: href, cover: cover || null };
  var p = el.selectFirst("p");
  if (p) {
    var s = clean(p.text());
    if (s) it.summary = s;
  }
  return it;
}

function parseList(doc) {
  var els = doc.select(".list-comic-item-wrap");
  if (!els.length) els = doc.select(".story_item, .search-story-item");
  var out = [], seen = {};
  els.forEach(function (el) {
    var it = item(el);
    if (it && !seen[it.url]) { seen[it.url] = 1; out.push(it); }
  });
  return out;
}

function getDoc(url) {
  var r = fetch(host(url), { headers: UA });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("Manganato HTTP " + r.status + " for " + host(url));
  return parseHtml(r.text(), host(url));
}

function browse(page, genre, type, state) {
  var url = SITE + "/genre/" + (genre || "all") + "?type=" + (type || "topview") +
    "&state=" + (state || "all") + "&page=" + page;
  var doc = getDoc(url);
  return doc ? parseList(doc) : [];
}

function slugOf(url) {
  var m = /\/manga\/([^\/?#]+)/.exec(String(url));
  if (!m) throw new Error("not a Manganato manga URL: " + url);
  return m[1];
}

// The site's synopsis is raw markdown: reduce links, images, emphasis, headings and code to plain text.
function mdPlain(t) {
  return t
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\(([^)\s]*)[^)]*\)/g, function (m, label) { return label; })
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?![\w*])/g, "$1$2")
    .replace(/~~(.+?)~~/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "- ")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function uniqueTrimmed(list) {
  var out = [];
  list.forEach(function (g) { g = String(g == null ? "" : g).replace(/\s+/g, " ").trim(); if (g && out.indexOf(g) < 0) out.push(g); });
  return out;
}

module.exports = {
  id: "manganato",
  name: "Manganato (MangaKakalot)",
  version: "1.3.0",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  preferences: [
    { key: "mirror", type: "select", title: "Mirror", default: SITE,
      summary: "MangaKakalot, Natomanga, Nelomanga and MangaBats are the same site. Pick another if one is down or blocked; your library is kept.",
      options: MIRRORS.map(function (m) { return { label: m[0], value: m[1] }; }) },
    { key: "domain", type: "text", title: "Custom site address", default: SITE,
      summary: "Only if every mirror has moved: a new address here overrides the mirror. Leave as https://www.manganato.gg to use the mirror." }
  ],
  rateLimitMs: 500,

  filters: {
    categories: [{ label: "All genres", value: "" }].concat(GENRES.map(function (g) { return { label: g[0], value: g[1] }; })),
    orderBys: [
      { label: "Most viewed", value: "topview" }, { label: "Latest update", value: "latest" },
      { label: "Newest", value: "newest" }
    ],
    tags: [{ label: "Any status", value: "" }, { label: "Ongoing", value: "ongoing" }, { label: "Completed", value: "completed" }]
  },

  browseNovels: function (page, f) {
    f = f || {};
    return browse(page, f.category, f.orderBy, f.tag);
  },

  popularNovels: function (page) { return browse(page, "", "topview", "all"); },

  searchNovels: function (query, page) {
    var q = clean(query).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    if (!q) return [];
    var doc = getDoc(SITE + "/search/story/" + encodeURIComponent(q) + "?page=" + page);
    return doc ? parseList(doc) : [];
  },

  parseNovel: function (url) {
    var slug = slugOf(url);
    var doc = getDoc(SITE + "/manga/" + slug);
    if (!doc) throw new Error("Manganato: manga not found: " + slug);
    var name = clean((doc.selectFirst(".manga-info-text h1") || doc.selectFirst("h1") || { text: function () { return ""; } }).text());
    var img = doc.selectFirst(".manga-info-pic img");
    var author = "", status = "Unknown", genres = [];
    doc.select(".manga-info-text li").forEach(function (li) {
      var t = clean(li.text());
      if (/^Author\(s\)\s*:/i.test(t)) author = clean(t.replace(/^Author\(s\)\s*:/i, ""));
      else if (/^Status\s*:/i.test(t)) status = clean(t.replace(/^Status\s*:/i, "")) || "Unknown";
      else if (li.hasClass("genres")) li.select("a").forEach(function (a) { genres.push(clean(a.text())); });
    });
    var box = doc.selectFirst("#contentBox");
    var summary = "";
    if (box) {
      var h = box.selectFirst("h2");
      if (h) h.remove();
      summary = mdPlain(String(box.wholeText())).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    }
    if (genres.length) summary = (summary ? summary + "\n\n" : "") + "Genres: " + genres.join(", ");

    var r = fetch(base() + "/api/manga/" + slug + "/chapters?limit=-1&offset=0", { headers: UA });
    if (!r.ok) throw new Error("Manganato HTTP " + r.status + " for the chapter list");
    var data = r.json();
    var list = (data && data.data && data.data.chapters) || [];
    var chapters = list.map(function (c) {
      var n = parseFloat(c.chapter_num);
      var ch = { name: clean(c.chapter_name) || ("Chapter " + c.chapter_num), url: SITE + "/manga/" + slug + "/" + c.chapter_slug };
      if (!isNaN(n)) ch.number = n;
      return ch;
    });
    // The site lists newest first; the app wants reading order, so reverse the list as is.
    chapters.reverse();

    return {
      name: name,
      cover: img ? (img.absUrl("src") || null) : null,
      author: author,
      summary: summary,
      status: status,
      genres: uniqueTrimmed(genres),
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var doc = getDoc(String(url));
    if (!doc) throw new Error("Manganato: chapter not found");
    var pages = [];
    doc.select(".container-chapter-reader img").forEach(function (im) {
      var s = im.absUrl("src") || im.absUrl("data-src");
      if (s && pages.indexOf(s) < 0) pages.push(s);
    });
    if (!pages.length) throw new Error("Manganato returned no pages for this chapter");
    return { headers: { "User-Agent": "NovelForge", "Referer": base() + "/" }, pages: pages };
  }
};
