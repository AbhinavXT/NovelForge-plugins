// MangaTown (https://www.mangatown.com), manga aggregator, scraped from its plain HTML pages:
// /directory/[<filters>/][N.htm][?sort] (catalogue, genre, status and sort), /search?name=..&page=N,
// /manga/<slug>/ (details and chapter list) and /manga/<slug>/[vXXX/]cNNN/ (newer chapters list every image as
// #viewer img.image; older ones show one img#image per N.html page, read one request per page).
// Needs NovelForge plugin API 3 (manga sources).
//
// Notes: the image CDN (zjcdn.mangahere.org) answers 403 without a Referer, so parseChapter returns the
// site as Referer (cover images want it too). Nothing on the site is paywalled. The "latest releases" sort and the status filter can be
// combined with a genre; the site's directory ignores a genre it does not know and lists everything.

var SITE = "https://www.mangatown.com";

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
  ["Action", "action"], ["Adventure", "adventure"], ["Comedy", "comedy"], ["Cooking", "cooking"],
  ["Doujinshi", "doujinshi"], ["Drama", "drama"], ["Ecchi", "ecchi"], ["Fantasy", "fantasy"],
  ["Gender Bender", "gender_bender"], ["Harem", "harem"], ["Historical", "historical"], ["Horror", "horror"],
  ["Josei", "josei"], ["Martial Arts", "martial_arts"], ["Mature", "mature"], ["Mecha", "mecha"],
  ["Mystery", "mystery"], ["One Shot", "one_shot"], ["Psychological", "psychological"], ["Romance", "romance"],
  ["School Life", "school_life"], ["Sci-fi", "sci_fi"], ["Seinen", "seinen"], ["Shoujo", "shoujo"],
  ["Shoujo Ai", "shoujo_ai"], ["Shounen", "shounen"], ["Shounen Ai", "shounen_ai"], ["Slice of Life", "slice_of_life"],
  ["Smut", "smut"], ["Sports", "sports"], ["Supernatural", "supernatural"], ["Tragedy", "tragedy"],
  ["Webtoons", "webtoons"], ["Yaoi", "yaoi"], ["Yuri", "yuri"]
];

function clean(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }

function getDoc(url) {
  var r = fetch(host(url), { headers: UA });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("MangaTown HTTP " + r.status + " for " + url);
  return parseHtml(r.text(), host(url));
}

function parseList(doc) {
  var out = [], seen = {};
  doc.select("ul.manga_pic_list > li").forEach(function (el) {
    var a = el.selectFirst("a.manga_cover");
    if (!a) return;
    var url = canon(a.absUrl("href"));
    if (!url || url.indexOf("/manga/") < 0 || seen[url]) return;
    var name = clean(a.attr("title") || "");
    if (!name) { var t = el.selectFirst("p.title a"); name = t ? clean(t.text()) : ""; }
    if (!name) return;
    var img = a.selectFirst("img");
    var cover = img ? (img.absUrl("src") || null) : null;
    if (cover) cover = cover.replace(/^http:\/\//, "https://");
    seen[url] = 1;
    out.push({ name: name, url: url, cover: cover });
  });
  return out;
}

function browse(page, genre, order, status) {
  var seg = (genre || status) ? "0-" + (genre || "0") + "-0-" + (status || "0") + "-0-0/" : "";
  var url = SITE + "/directory/" + seg + (page > 1 ? page + ".htm" : "") + (order ? "?" + order : "");
  var doc = getDoc(url);
  return doc ? parseList(doc) : [];
}

function uniqueTrimmed(list) {
  var out = [];
  list.forEach(function (g) { g = String(g == null ? "" : g).replace(/\s+/g, " ").trim(); if (g && out.indexOf(g) < 0) out.push(g); });
  return out;
}

module.exports = {
  id: "mangatown",
  name: "MangaTown",
  version: "1.0.1",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of MangaTown if it moves to a new domain (default https://www.mangatown.com). Your library is kept; image servers are unchanged." }
  ],
  rateLimitMs: 500,

  filters: {
    categories: [{ label: "All genres", value: "" }].concat(GENRES.map(function (g) { return { label: g[0], value: g[1] }; })),
    orderBys: [
      { label: "Most viewed", value: "" }, { label: "Latest update", value: "last_chapter_time.za" },
      { label: "Rating", value: "rating.za" }, { label: "A-Z", value: "name.az" }
    ],
    tags: [{ label: "Any status", value: "" }, { label: "Ongoing", value: "ongoing" }, { label: "Completed", value: "completed" }]
  },

  browseNovels: function (page, f) {
    f = f || {};
    return browse(page, f.category, f.orderBy, f.tag);
  },

  popularNovels: function (page) { return browse(page, "", "", ""); },

  searchNovels: function (query, page) {
    var q = clean(query);
    if (!q) return [];
    var doc = getDoc(SITE + "/search?name=" + encodeURIComponent(q).replace(/%20/g, "+") + "&page=" + page);
    return doc ? parseList(doc) : [];
  },

  parseNovel: function (url) {
    var m = /\/manga\/([^\/?#]+)/.exec(String(url));
    if (!m) throw new Error("not a MangaTown manga URL: " + url);
    var doc = getDoc(SITE + "/manga/" + m[1] + "/");
    if (!doc) throw new Error("MangaTown: manga not found: " + m[1]);
    var h1 = doc.selectFirst("h1.title-top");
    var img = doc.selectFirst(".detail_info img");
    var author = [], genres = [], status = "Unknown", summary = "", alt = "";
    doc.select(".detail_info ul > li").forEach(function (li) {
      var b = li.selectFirst("b");
      var label = b ? clean(b.text()) : "";
      if (/^Author/i.test(label)) li.select("a").forEach(function (a) { author.push(clean(a.text())); });
      else if (/^Genre/i.test(label)) li.select("a").forEach(function (a) { genres.push(clean(a.text())); });
      else if (/^Status/i.test(label)) {
        var sm = /(Ongoing|Completed)/i.exec(li.text());
        if (sm) status = sm[1].charAt(0).toUpperCase() + sm[1].slice(1).toLowerCase();
      } else if (/^Alternative/i.test(label)) alt = clean(li.text().replace(/^Alternative Name:/i, ""));
    });
    var sh = doc.selectFirst("#show");
    if (sh) {
      var a = sh.selectFirst("a");
      if (a) a.remove();
      summary = clean(sh.text());
    }
    if (alt) summary = (summary ? summary + "\n\n" : "") + "Alternative titles: " + alt;
    if (genres.length) summary = (summary ? summary + "\n\n" : "") + "Genres: " + genres.join(", ");

    var chapters = [], seen = {};
    doc.select("ul.chapter_list li").forEach(function (li) {
      var a = li.selectFirst("a");
      if (!a) return;
      var cu = canon(a.absUrl("href"));
      if (!cu || seen[cu]) return;
      seen[cu] = 1;
      var name = clean(a.text());
      var extra = li.select("span").filter(function (s) { return !s.hasClass("time") && !/^Vol/i.test(clean(s.text())); });
      if (extra.length) { var e = clean(extra[0].text()); if (e) name += ": " + e; }
      var ch = { name: name || "Chapter", url: cu };
      var nm = /\/c(\d+(?:\.\d+)?)\/?$/.exec(cu);
      if (nm) ch.number = parseFloat(nm[1]);
      chapters.push(ch);
    });
    // The site lists newest first; the app wants reading order.
    chapters.reverse();

    return {
      name: h1 ? clean(h1.text()) : "",
      cover: img ? ((img.absUrl("src") || "").replace(/^http:\/\//, "https://") || null) : null,
      author: author.join(", "),
      summary: summary,
      status: status,
      genres: uniqueTrimmed(genres),
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var doc = getDoc(String(url));
    if (!doc) throw new Error("MangaTown: chapter not found");
    var pages = [];
    function add(im) {
      var s = im.absUrl("src") || im.absUrl("data-src");
      if (s && pages.indexOf(s) < 0) pages.push(s);
    }
    // Newer chapters carry every image in one page; older ones show one image per N.html page.
    doc.select("#viewer img.image").forEach(add);
    if (!pages.length) {
      var tp = /total_pages\s*=\s*(\d+)/.exec(doc.html());
      var total = Math.min(tp ? parseInt(tp[1], 10) : 0, 400);
      var first = doc.selectFirst("#viewer img#image");
      if (first) add(first);
      var root = String(url).replace(/\/(\d+\.html)?$/, "/");
      for (var n = 2; n <= total; n++) {
        var d = getDoc(root + n + ".html");
        var im = d && d.selectFirst("#viewer img#image");
        if (im) add(im);
      }
    }
    if (!pages.length) throw new Error("MangaTown returned no pages for this chapter");
    return { headers: { "User-Agent": "NovelForge", "Referer": base() + "/" }, pages: pages };
  }
};
