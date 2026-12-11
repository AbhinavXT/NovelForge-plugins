// MangaRead (https://www.mangaread.org), manga, manhwa and manhua. Needs NovelForge plugin API 3.
//
// The site runs the Madara WordPress theme, so this plugin is a small, reusable Madara template:
// edit the constants below for another Madara site. It reads HTML only:
//   - catalog: /manga/page/N/?m_orderby=..    (a .page-item-detail card per series)
//   - search and filters: /page/N/?s=..&post_type=wp-manga&genre[]=..&status[]=..  (.c-tabs-item__content cards)
//   - details: the series page; chapters from POST <series>/ajax/chapters/ (falls back to the admin-ajax
//     "manga_get_chapters" action, then to the chapters embedded in the page)
//   - chapter pages: img.wp-manga-chapter-img in the chapter page
// Chapter images are on the same site and need no Referer. No paid or locked chapters were found.

var SITE = "https://www.mangaread.org";

// Site address (mirror pattern): library URLs stay on SITE; fetches use the address from settings and
// links read back from the mirror are mapped to SITE again.
function siteBase() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
function host(url) { var b = siteBase(), u = String(url); return b !== SITE && u.indexOf(SITE) === 0 ? b + u.slice(SITE.length) : u; }
function canon(url) { var b = siteBase(), u = String(url); return b !== SITE && u.indexOf(b) === 0 ? SITE + u.slice(b.length) : u; }
var POST_TYPE = "wp-manga";            // the theme's post type, used by search
var CATALOG_PATH = "/manga/";          // series archive; series live under the same prefix
var UA = { "User-Agent": "NovelForge" };

// [label, slug] from the site's advanced search.
var GENRES = [
  ["Action", "action"], ["Adventure", "adventure"], ["Animated", "animated"], ["Anime", "anime"], ["Cartoon", "cartoon"], ["Comedy", "comedy"], ["Comic", "comic"], ["Completed", "completed"], ["Cooking", "cooking"], ["Detective", "detective"], ["Doujinshi", "doujinshi"], ["Drama", "drama"], ["Ecchi", "ecchi"], ["Fantasy", "fantasy"], ["Gender Bender", "gender-bender"], ["Harem", "harem"], ["Historical", "historical"], ["Horror", "horror"], ["Isekai", "isekai"], ["Josei", "josei"], ["Magic", "magic"], ["Manga", "manga"], ["Manhua", "manhua"], ["Manhwa", "manhwa"], ["Martial Arts", "martial-arts"], ["Mature", "mature"], ["Mecha", "mecha"], ["Military", "military"], ["Mystery", "mystery"], ["One shot", "one-shot"], ["Psychological", "psychological"], ["Reincarnation", "reincarnation"], ["Romance", "romance"], ["School Life", "school-life"], ["Sci-fi", "sci-fi"], ["Seinen", "seinen"], ["Shoujo", "shoujo"], ["Shoujo Ai", "shoujo-ai"], ["Shounen", "shounen"], ["Shounen Ai", "shounen-ai"], ["Slice of Life", "slice-of-life"], ["Smut", "smut"], ["Sports", "sports"], ["Super Power", "super-power"], ["Supernatural", "supernatural"], ["Thriller", "thriller"], ["Tragedy", "tragedy"], ["Webtoon", "webtoon"]
];
var STATUSES = [["Ongoing", "on-going"], ["Completed", "end"], ["Canceled", "canceled"], ["On hold", "on-hold"]];
var ORDERS = [["Most views", "views"], ["Trending", "trending"], ["Latest update", "latest"], ["New", "new-manga"], ["Rating", "rating"], ["A-Z", "alphabet"]];

function opts(list) { return list.map(function (p) { return { label: p[0], value: p[1] }; }); }
function clean(s) { return String(s || "").replace(/\s+/g, " ").trim(); }
function enc(s) { return encodeURIComponent(s); }

// ---- listing cards ----------------------------------------------------------

// The largest URL of a srcset, else src / data-src, with Madara's stray whitespace removed.
function imgUrl(img) {
  if (!img) return null;
  var srcset = img.attr("data-srcset") || img.attr("srcset");
  if (srcset) {
    var best = null, bw = -1;
    String(srcset).split(",").forEach(function (part) {
      var p = clean(part).split(" ");
      var w = parseInt(p[1], 10) || 0;
      if (p[0] && w > bw) { best = p[0]; bw = w; }
    });
    if (best) return best;
  }
  var u = clean(img.attr("data-src") || img.attr("data-lazy-src") || img.attr("src"));
  return u || null;
}

function cards(doc, cardSel) {
  var out = [];
  doc.select(cardSel).forEach(function (c) {
    var a = c.selectFirst(".post-title a") || c.selectFirst("h3 a, h5 a");
    if (!a) return;
    var href = canon(a.absUrl("href"));
    var name = clean(a.text());
    if (!href || !name) return;
    out.push({ name: name, url: href, cover: imgUrl(c.selectFirst("img")) });
  });
  return out;
}

function fetchPage(url) {
  var r = fetch(host(url), { headers: UA });
  if (r.status === 404) return null; // past the last page
  if (!r.ok) throw new Error("MangaRead HTTP " + r.status + " for " + url);
  return parseHtml(r.text(), host(url));
}

function catalog(page, order) {
  var doc = fetchPage(SITE + CATALOG_PATH + "page/" + page + "/?m_orderby=" + enc(order || "views"));
  return doc ? cards(doc, ".page-item-detail") : [];
}

function search(query, page, f) {
  f = f || {};
  var q = "s=" + enc(query || "") + "&post_type=" + POST_TYPE + "&m_orderby=" + enc(f.order || "");
  if (f.genre) q += "&genre%5B%5D=" + enc(f.genre);
  if (f.status) q += "&status%5B%5D=" + enc(f.status);
  var doc = fetchPage(SITE + "/page/" + page + "/?" + q);
  return doc ? cards(doc, ".c-tabs-item__content") : [];
}

// ---- details ----------------------------------------------------------------

function field(doc, heading) {
  var items = doc.select(".post-content_item");
  for (var i = 0; i < items.length; i++) {
    var h = items[i].selectFirst(".summary-heading");
    if (h && clean(h.text()).toLowerCase().indexOf(heading) === 0) {
      var c = items[i].selectFirst(".summary-content");
      return c ? clean(c.text()) : "";
    }
  }
  return "";
}

function chapterList(root, seriesUrl) {
  var list = [];
  root.select("li.wp-manga-chapter").forEach(function (li) {
    var a = li.selectFirst("a");
    if (!a) return;
    var href = canon(a.absUrl("href"));
    if (!href || href.charAt(href.length - 1) === "#") return;
    // Paid / locked chapters in Madara sites carry a premium class or a coin icon: skip them.
    if (li.hasClass("premium") || li.hasClass("locked") || li.selectFirst(".premium-block, .coin, .icon-lock")) return;
    var name = clean(a.text());
    var m = /(\d+(?:\.\d+)?)/.exec(name);
    var ch = { name: name, url: href };
    if (m) ch.number = parseFloat(m[1]);
    list.push(ch);
  });
  return list;
}

function loadChapters(doc, url) {
  var base = url.replace(/\/+$/, "");
  var list = [];
  var r = fetch(host(base + "/ajax/chapters/"), { method: "POST", headers: UA, body: "" });
  if (r.ok) list = chapterList(parseHtml(r.text(), url), url);
  if (!list.length) {
    // Older Madara: POST admin-ajax with the manga's post id.
    var idEl = doc.selectFirst("[data-post], #manga-chapters-holder");
    var id = idEl && (idEl.attr("data-post") || idEl.attr("data-id"));
    if (id) {
      var r2 = fetch(host(SITE + "/wp-admin/admin-ajax.php"), { method: "POST", headers: UA, body: { action: "manga_get_chapters", manga: id } });
      if (r2.ok) list = chapterList(parseHtml(r2.text(), url), url);
    }
  }
  if (!list.length) list = chapterList(doc, url);
  return list;
}

function mapStatus(s) {
  s = String(s || "").toLowerCase().replace(/[^a-z]/g, "");
  if (s === "ongoing") return "Ongoing";
  if (s === "completed" || s === "end") return "Completed";
  if (s === "onhold") return "Hiatus";
  if (s === "canceled" || s === "cancelled") return "Dropped";
  return "Unknown";
}

function uniqueTrimmed(list) {
  var out = [];
  list.forEach(function (g) { g = String(g == null ? "" : g).replace(/\s+/g, " ").trim(); if (g && out.indexOf(g) < 0) out.push(g); });
  return out;
}

module.exports = {
  id: "mangaread",
  name: "MangaRead",
  version: "1.1.1",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of MangaRead if it moves to a new domain (default https://www.mangaread.org). Your library is kept; the chapter pages are served by the site itself, so they follow this address too." }
  ],
  rateLimitMs: 500,

  filters: {
    categories: [{ label: "Any status", value: "" }].concat(opts(STATUSES)),
    orderBys: opts(ORDERS),
    tags: [{ label: "Any genre", value: "" }].concat(opts(GENRES))
  },

  browseNovels: function (page, f) {
    f = f || {};
    if (f.tag || f.category) return search("", page, { genre: f.tag, status: f.category, order: f.orderBy || "views" });
    return catalog(page, f.orderBy || "views");
  },

  popularNovels: function (page) { return catalog(page, "views"); },

  searchNovels: function (query, page) { return search(query, page, { order: "" }); },

  parseNovel: function (url) {
    var doc = fetchPage(url);
    if (!doc) throw new Error("MangaRead series not found: " + url);
    var h1 = doc.selectFirst(".post-title h1");
    if (!h1) throw new Error("Not a MangaRead series page: " + url);
    h1.select("span").forEach(function (s) { s.remove(); }); // "HOT" / "NEW" badges
    var cover = imgUrl(doc.selectFirst(".summary_image img"));
    var desc = doc.selectFirst(".description-summary .summary__content");
    var summary = "";
    if (desc) {
      desc.select("h1, h2, h3, h4").forEach(function (h) { h.remove(); }); // "A brief description of ..." heading
      summary = desc.select("p").map(function (p) { return clean(p.text()); }).filter(function (t) { return t; }).join("\n\n") || clean(desc.text());
    }
    var genres = field(doc, "genre");
    if (genres) summary += (summary ? "\n\n" : "") + "Genres: " + genres;

    var chapters = loadChapters(doc, url);
    // The site lists newest first (and may have gaps in numbering): oldest first for the app.
    chapters.reverse();

    return {
      name: clean(h1.text()),
      cover: cover,
      author: field(doc, "author"),
      summary: summary,
      status: mapStatus(field(doc, "status")),
      genres: uniqueTrimmed(genres.split(",")),
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var doc = fetchPage(url);
    if (!doc) throw new Error("MangaRead chapter not found: " + url);
    var pages = [];
    doc.select("img.wp-manga-chapter-img").forEach(function (img) {
      var u = imgUrl(img);
      if (u && /^https?:/i.test(u) && pages.indexOf(u) < 0) pages.push(u);
    });
    if (!pages.length) throw new Error("MangaRead returned no pages for this chapter (it may be locked)");
    return { headers: { "User-Agent": "NovelForge", "Referer": siteBase() + "/" }, pages: pages };
  }
};
