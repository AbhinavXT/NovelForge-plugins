// MangaKatana (https://mangakatana.com), manga aggregator, scraped from its plain HTML pages:
// /manga/page/N?filter=1&order=.. (catalogue and sort order), /genre/<slug>/page/N, /?search=..&search_by=m_name,
// /manga/<slug>.<id> (details and chapter list) and /manga/<slug>.<id>/cN (page images).
// Needs NovelForge plugin API 3 (manga sources).
//
// Notes: the chapter page carries its image links in an inline script array ("var xxxx=['https://...jpg', ..]",
// the variable name changes, so it is found by shape). The links carry a token; parseChapter is cheap to
// call again for fresh ones. Nothing on the site is paywalled. The site is the single constant below:
// it changes domain from time to time (Site address setting).

var SITE = "https://mangakatana.com";

// Site address (mirror pattern): library URLs stay on SITE; fetches use the address from settings and
// links read back from the mirror are mapped to SITE again.
function base() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
function host(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(SITE) === 0 ? b + u.slice(SITE.length) : u; }
function canon(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(b) === 0 ? SITE + u.slice(b.length) : u; }
var UA = { "User-Agent": "NovelForge" };

var GENRES = [
  ["4 koma", "4-koma"], ["Action", "action"], ["Adult", "adult"], ["Adventure", "adventure"], ["Artbook", "artbook"],
  ["Award winning", "award-winning"], ["Comedy", "comedy"], ["Cooking", "cooking"], ["Doujinshi", "doujinshi"],
  ["Drama", "drama"], ["Ecchi", "ecchi"], ["Erotica", "erotica"], ["Fantasy", "fantasy"], ["Gender bender", "gender-bender"],
  ["Gore", "gore"], ["Harem", "harem"], ["Historical", "historical"], ["Horror", "horror"], ["Isekai", "isekai"],
  ["Josei", "josei"], ["Loli", "loli"], ["Manhua", "manhua"], ["Manhwa", "manhwa"], ["Martial arts", "martial-arts"],
  ["Mecha", "mecha"], ["Medical", "medical"], ["Music", "music"], ["Mystery", "mystery"], ["One shot", "one-shot"],
  ["Overpowered MC", "overpowered-mc"], ["Psychological", "psychological"], ["Reincarnation", "reincarnation"],
  ["Romance", "romance"], ["School life", "school-life"], ["Sci-fi", "sci-fi"], ["Seinen", "seinen"],
  ["Sexual violence", "sexual-violence"], ["Shota", "shota"], ["Shoujo", "shoujo"], ["Shoujo ai", "shoujo-ai"],
  ["Shounen", "shounen"], ["Shounen ai", "shounen-ai"], ["Slice of life", "slice-of-life"], ["Sports", "sports"],
  ["Super power", "super-power"], ["Supernatural", "supernatural"], ["Survival", "survival"], ["Time travel", "time-travel"],
  ["Tragedy", "tragedy"], ["Webtoon", "webtoon"], ["Yaoi", "yaoi"], ["Yuri", "yuri"]
];

function clean(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }

function getDoc(url) {
  var r = fetch(host(url), { headers: UA });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("MangaKatana HTTP " + r.status + " for " + url);
  return parseHtml(r.text(), host(url));
}

function parseList(doc) {
  var out = [], seen = {};
  doc.select("#book_list .item").forEach(function (el) {
    var a = el.selectFirst("h3.title a");
    if (!a) return;
    var url = canon(a.absUrl("href"));
    if (!url || url.indexOf("/manga/") < 0 || seen[url]) return;
    var name = clean(a.text());
    if (!name) return;
    var img = el.selectFirst("img");
    var it = { name: name, url: url, cover: img ? (img.absUrl("src") || null) : null };
    var s = el.selectFirst(".summary");
    if (s) { var t = clean(s.text()); if (t) it.summary = t; }
    seen[url] = 1;
    out.push(it);
  });
  return out;
}

function browse(page, genre, order) {
  var p = page > 1 ? "/page/" + page : "";
  var url = genre ? SITE + "/genre/" + genre + p
    : SITE + "/manga" + p + "?filter=1&order=" + (order || "latest");
  var doc = getDoc(url);
  return doc ? parseList(doc) : [];
}

function uniqueTrimmed(list) {
  var out = [];
  list.forEach(function (g) { g = String(g == null ? "" : g).replace(/\s+/g, " ").trim(); if (g && out.indexOf(g) < 0) out.push(g); });
  return out;
}

module.exports = {
  id: "mangakatana",
  name: "MangaKatana",
  version: "1.0.1",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of MangaKatana if it moves to a new domain (default https://mangakatana.com). Your library is kept; image servers are unchanged." }
  ],
  rateLimitMs: 500,

  filters: {
    categories: [{ label: "All genres", value: "" }].concat(GENRES.map(function (g) { return { label: g[0], value: g[1] }; })),
    orderBys: [
      { label: "Latest update", value: "latest" }, { label: "New manga", value: "new" },
      { label: "A-Z", value: "az" }, { label: "Number of chapters", value: "numc" }
    ]
  },

  browseNovels: function (page, f) {
    f = f || {};
    return browse(page, f.category, f.orderBy);
  },

  popularNovels: function (page) { return browse(page, "", "latest"); },

  searchNovels: function (query, page) {
    var q = clean(query);
    if (!q) return [];
    var url = SITE + (page > 1 ? "/page/" + page : "/") + "?search=" + encodeURIComponent(q) + "&search_by=m_name";
    var doc = getDoc(url);
    return doc ? parseList(doc) : [];
  },

  parseNovel: function (url) {
    var u = String(url);
    if (u.indexOf("/manga/") < 0) throw new Error("not a MangaKatana manga URL: " + url);
    var doc = getDoc(u.replace(/\/c[\d.]+.*$/, ""));
    if (!doc) throw new Error("MangaKatana: manga not found: " + url);
    var h1 = doc.selectFirst("h1.heading");
    var img = doc.selectFirst("#single_book .cover img");
    var author = [], genres = [], status = "Unknown";
    doc.select("#single_book ul.meta .author").forEach(function (a) { author.push(clean(a.text())); });
    doc.select("#single_book ul.meta .genres a").forEach(function (a) { genres.push(clean(a.text())); });
    var st = doc.selectFirst("#single_book ul.meta .status");
    if (st) status = clean(st.text()) || "Unknown";
    var summary = "";
    var sp = doc.selectFirst("#single_book .summary p");
    if (sp) {
      summary = parseHtml(String(sp.html()).replace(/<br\s*\/?>/gi, "\n")).text();
      summary = String(summary).replace(/[ \t]*\n[ \t]*/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    }
    var alt = doc.selectFirst("#single_book .alt_name");
    if (alt && clean(alt.text())) summary = (summary ? summary + "\n\n" : "") + "Alternative titles: " + clean(alt.text());
    if (genres.length) summary = (summary ? summary + "\n\n" : "") + "Genres: " + genres.join(", ");

    var chapters = [];
    doc.select(".chapters .chapter a").forEach(function (a) {
      var cu = canon(a.absUrl("href"));
      if (!cu) return;
      var name = clean(a.text());
      var ch = { name: name || "Chapter", url: cu };
      var m = /^(?:Chapter|Ch\.?|Episode)\s*(\d+(?:\.\d+)?)/i.exec(name) || /\/c(\d+(?:\.\d+)?)\/?$/.exec(cu);
      if (m) ch.number = parseFloat(m[1]);
      chapters.push(ch);
    });
    // The site lists newest first; the app wants reading order.
    chapters.reverse();

    return {
      name: h1 ? clean(h1.text()) : "",
      cover: img ? (img.absUrl("src") || null) : null,
      author: author.join(", "),
      summary: summary,
      status: status,
      genres: uniqueTrimmed(genres),
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var r = fetch(host(String(url)), { headers: UA });
    if (!r.ok) throw new Error("MangaKatana HTTP " + r.status + " for the chapter");
    var html = r.text();
    var pages = [];
    var re = /\[\s*'(https?:\/\/[^\]]*?)'\s*,?\s*\]/g, m;
    while ((m = re.exec(html)) !== null) {
      var list = m[1].split(/'\s*,\s*'/);
      if (list.length > pages.length) pages = list;
    }
    if (!pages.length) throw new Error("MangaKatana returned no pages for this chapter");
    return { headers: { "User-Agent": "NovelForge", "Referer": base() + "/" }, pages: pages };
  }
};
