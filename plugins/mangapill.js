// Mangapill (https://mangapill.com), manga aggregator, scraped from its plain HTML pages:
// /search (catalogue, search and filters), /manga/{id}/{slug} (details and chapter list) and
// /chapters/{id}/{slug} (page images, img.js-page[data-src]).
// Needs NovelForge plugin API 3 (manga sources).
//
// Notes: the image CDN answers 403 without "Referer: https://mangapill.com/", so parseChapter returns
// that header for the app to send with every page. Nothing on the site is paywalled. The site
// has no sort order or empty-query listing: the "popular" list is the catalogue filtered to
// manga (type), in the site's own order.

var SITE = "https://mangapill.com";

// Site address (mirror pattern): URLs kept in the library stay canonical (SITE); only fetches use the
// address from settings, and links read back from a mirror are mapped to SITE again.
function base() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
function host(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(SITE) === 0 ? b + u.slice(SITE.length) : u; }
function canon(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(b) === 0 ? SITE + u.slice(b.length) : u; }
var UA = { "User-Agent": "NovelForge" };

var STATUS = { "publishing": "Ongoing", "finished": "Completed", "on hiatus": "Hiatus", "discontinued": "Dropped", "not yet published": "Upcoming" };

function list(page, q, type, genre) {
  var url = SITE + "/search?q=" + encodeURIComponent(q || "") + "&type=" + encodeURIComponent(type || "") +
    "&status=" + (genre ? "&genre=" + encodeURIComponent(genre) : "") + "&page=" + page;
  var doc = fetchHtml(host(url), { headers: UA });
  var covers = {};
  doc.select("a.relative.block[href^=/manga/]").forEach(function (a) {
    var img = a.selectFirst("img");
    if (img) covers[canon(a.absUrl("href"))] = img.absUrl("data-src") || img.absUrl("src");
  });
  var seen = {}, out = [];
  doc.select("a.mb-2[href^=/manga/]").forEach(function (a) {
    var u = canon(a.absUrl("href"));
    var t = a.selectFirst("div");
    if (seen[u] || !t) return;
    seen[u] = true;
    out.push({ name: t.text().trim(), url: u, cover: covers[u] || null });
  });
  return out;
}

// Value of the "<label>Name</label><div>value</div>" block on the series page.
function field(doc, label) {
  var ls = doc.select("label.text-secondary");
  for (var i = 0; i < ls.length; i++) {
    if (ls[i].text().trim() === label) {
      var d = ls[i].next();
      return d ? d.text().trim() : "";
    }
  }
  return "";
}

// The links after the "Genres" label on the series page.
function genreLinks(doc) {
  var ls = doc.select("label.text-secondary");
  for (var i = 0; i < ls.length; i++) {
    if (ls[i].text().trim() === "Genres" && ls[i].parent()) return ls[i].parent().select("a").map(function (a) { return a.text(); });
  }
  return [];
}

function uniqueTrimmed(list) {
  var out = [];
  list.forEach(function (g) { g = String(g == null ? "" : g).replace(/\s+/g, " ").trim(); if (g && out.indexOf(g) < 0) out.push(g); });
  return out;
}

module.exports = {
  id: "mangapill",
  name: "Mangapill",
  version: "1.2.0",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of Mangapill if it moves to a new domain (default https://mangapill.com). Your library is kept; image servers are unchanged." }
  ],
  rateLimitMs: 500,

  filters: {
    categories: [
      { label: "Manga", value: "manga" }, { label: "Manhua", value: "manhua" }, { label: "One-shot", value: "one-shot" },
      { label: "Doujinshi", value: "doujinshi" }, { label: "OEL", value: "oel" }, { label: "Novel", value: "novel" }
    ],
    tags: [{ label: "Any", value: "" }].concat([
      "Action", "Adventure", "Cars", "Comedy", "Dementia", "Demons", "Doujinshi", "Drama", "Ecchi", "Fantasy",
      "Game", "Gender Bender", "Harem", "Historical", "Horror", "Isekai", "Josei", "Kids", "Magic", "Martial Arts",
      "Mecha", "Military", "Music", "Mystery", "Parody", "Police", "Psychological", "Romance", "Samurai", "School",
      "Sci-Fi", "Seinen", "Shoujo", "Shoujo Ai", "Shounen", "Shounen Ai", "Slice of Life", "Space", "Sports",
      "Super Power", "Supernatural", "Thriller", "Tragedy", "Vampire", "Yaoi", "Yuri"
    ].map(function (t) { return { label: t, value: t }; }))
  },

  browseNovels: function (page, f) {
    f = f || {};
    return list(page, "", f.category || "manga", f.tag);
  },

  popularNovels: function (page) {
    return list(page, "", "manga");
  },

  searchNovels: function (query, page) {
    return list(page, query, "");
  },

  parseNovel: function (url) {
    var doc = fetchHtml(host(url), { headers: UA });
    var h1 = doc.selectFirst("h1");
    var cover = doc.selectFirst("meta[property=og:image]");
    var p = doc.selectFirst("p.text--secondary");
    var summary = "";
    if (p) {
      p.select("br").forEach(function (b) { b.replaceWith(parseHtml("<span>\n</span>").selectFirst("span")); });
      summary = p.wholeText().replace(/\n{3,}/g, "\n\n").trim();
    }

    var chapters = [];
    doc.select("#chapters a[href^=/chapters/]").forEach(function (a) {
      var name = (a.attr("title") || a.text()).trim();
      var ch = { name: name, url: canon(a.absUrl("href")) };
      var n = /(\d+(?:\.\d+)?)\s*$/.exec(name);
      if (n) ch.number = parseFloat(n[1]);
      chapters.push(ch);
    });
    chapters.reverse(); // the site lists newest first

    return {
      name: h1 ? h1.text().trim() : "",
      cover: cover ? cover.attr("content") : null,
      summary: summary,
      status: STATUS[field(doc, "Status")] || "Unknown",
      genres: uniqueTrimmed(genreLinks(doc)),
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var doc = fetchHtml(host(url), { headers: UA });
    var pages = [];
    doc.select("img.js-page").forEach(function (i) {
      var s = i.absUrl("data-src") || i.absUrl("src");
      if (s) pages.push(s);
    });
    if (!pages.length) throw new Error("Mangapill returned no pages for this chapter");
    return { headers: { "Referer": base() + "/", "User-Agent": "NovelForge" }, pages: pages };
  }
};
