// MangaEclipse (https://mangaeclipse.com), manga, manhwa and manhua. Needs NovelForge plugin API 3.
// Theme: Madara (WordPress). Generated from templates/madara.js; edit the template, then regenerate.
// Free; chapters inline; images lazy-loaded. A locked chapter, if any, is skipped.

var SITE_CONFIG = {
  "id": "mangaeclipse",
  "name": "MangaEclipse",
  "site": "https://mangaeclipse.com",
  "lang": "en",
  "nsfw": false,
  "catalogPath": "/manga/",
  "imgSelector": ".reading-content img.wp-manga-chapter-img"
};

// ---- Madara template body (needs SITE_CONFIG, defined above in each generated plugin) ----
// Reads HTML only:
//   - catalog: <catalogPath>page/N/?m_orderby=..   (a .page-item-detail card per series)
//   - search and filters: /page/N/?s=..&post_type=wp-manga&status[]=..   (.c-tabs-item__content cards)
//   - details: the series page; chapters inline (li.wp-manga-chapter), else POST <series>/ajax/chapters/,
//     else (only if that request fails) the admin-ajax "manga_get_chapters" action
//   - chapter pages: the images inside .reading-content (lazy attributes resolved)

var SITE = SITE_CONFIG.site;
var NAME = SITE_CONFIG.name;
var CATALOG_PATH = SITE_CONFIG.catalogPath || "/manga/";
var IMG_SELECTOR = SITE_CONFIG.imgSelector || ".reading-content img";
var UA = { "User-Agent": "NovelForge" };

// Site address (mirror pattern): library URLs stay on SITE; fetches use the address from settings and
// links read back from the mirror are mapped to SITE again.
function siteBase() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
function host(url) { var b = siteBase(), u = String(url); return b !== SITE && u.indexOf(SITE) === 0 ? b + u.slice(SITE.length) : u; }
function canon(url) { var b = siteBase(), u = String(url); return b !== SITE && u.indexOf(b) === 0 ? SITE + u.slice(b.length) : u; }

var STATUSES = [["Ongoing", "on-going"], ["Completed", "end"], ["Canceled", "canceled"], ["On hold", "on-hold"]];
var ORDERS = [["Most views", "views"], ["Trending", "trending"], ["Latest update", "latest"], ["New", "new-manga"], ["Rating", "rating"], ["A-Z", "alphabet"]];

function opts(list) { return list.map(function (p) { return { label: p[0], value: p[1] }; }); }
function clean(s) { return String(s || "").replace(/\s+/g, " ").trim(); }
function enc(s) { return encodeURIComponent(s); }

// ---- listing cards ----------------------------------------------------------

function realSrc(v) {
  v = clean(v);
  if (!v || /^data:/i.test(v) || /dflazy|placeholder/i.test(v)) return null;
  return v;
}

// Cover / page image URL: lazy attributes first (Madara keeps the real URL there), then src.
function imgUrl(img) {
  if (!img) return null;
  var keys = ["data-src", "data-lazy-src", "data-cfsrc", "data-original", "src"];
  for (var i = 0; i < keys.length; i++) {
    var u = realSrc(img.attr(keys[i]));
    if (u) return u;
  }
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
  return null;
}

// Ads, banners, spacers and placeholders that sit inside the reader container.
function isJunkPage(img, u) {
  if (/\.gif(\?|#|$)/i.test(u) || /^data:/i.test(u)) return true;
  if (/(^|[\/_.-])(ads?|banner|banners|advert|sponsor|logo|placeholder|blank|spacer)([\/_.-]|$)/i.test(u)) return true;
  var cls = String(img.attr("class") || "") + " " + String(img.attr("id") || "");
  if (/\b(ads?|banner|advert|sponsor|adsbygoogle)\b/i.test(cls)) return true;
  var w = parseInt(img.attr("width"), 10), h = parseInt(img.attr("height"), 10);
  if (w > 0 && h > 0 && (w <= 5 || h <= 5)) return true;
  return false;
}

function cards(doc, cardSel) {
  var out = [];
  var seen = {};
  doc.select(cardSel).forEach(function (c) {
    var a = c.selectFirst(".post-title a") || c.selectFirst("h3 a, h4 a, h5 a");
    if (!a) return;
    var href = canon(a.absUrl("href"));
    var name = clean(a.text());
    if (!href || !name || seen[href]) return;
    seen[href] = true;
    out.push({ name: name, url: href, cover: imgUrl(c.selectFirst("img")) });
  });
  return out;
}

function fetchPage(url) {
  var r = fetch(host(url), { headers: UA });
  if (r.status === 404) return null; // past the last page
  if (!r.ok) throw new Error(NAME + " HTTP " + r.status + " for " + url);
  return parseHtml(r.text(), host(url));
}

function catalog(page, order) {
  var doc = fetchPage(SITE + CATALOG_PATH + "page/" + page + "/?m_orderby=" + enc(order || "views"));
  return doc ? cards(doc, ".page-item-detail") : [];
}

function search(query, page, f) {
  f = f || {};
  var q = "s=" + enc(query || "") + "&post_type=wp-manga";
  if (f.order) q += "&m_orderby=" + enc(f.order);
  if (f.status) q += "&status%5B%5D=" + enc(f.status);
  var doc = fetchPage(SITE + "/page/" + page + "/?" + q);
  if (!doc) return [];
  var list = cards(doc, ".c-tabs-item__content");
  return list.length ? list : cards(doc, ".page-item-detail");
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

function chapterList(root) {
  var list = [];
  var seen = {};
  root.select("li.wp-manga-chapter").forEach(function (li) {
    if (li.select("li.wp-manga-chapter").length > 1) return; // a volume row that wraps its chapters
    var a = li.selectFirst("a");
    if (!a) return;
    var href = canon(a.absUrl("href"));
    if (!href || href.charAt(href.length - 1) === "#" || seen[href]) return;
    // Paid / locked chapters carry a premium class or a coin / lock icon: skip them.
    if (li.hasClass("premium") || li.hasClass("locked") || li.hasClass("chapter-lock") ||
        li.selectFirst(".premium-block, .coin, .icon-lock, .fa-lock, .chapter-lock, .premium")) return;
    seen[href] = true;
    var name = clean(a.text());
    var m = /(\d+(?:\.\d+)?)/.exec(name);
    var ch = { name: name, url: href };
    if (m) ch.number = parseFloat(m[1]);
    list.push(ch);
  });
  return list;
}

function loadChapters(doc, url) {
  var list = chapterList(doc);
  if (list.length) return list;
  var base = url.replace(/\/+$/, "");
  var r = fetch(host(base + "/ajax/chapters/"), { method: "POST", headers: UA, body: "" });
  if (r.ok) return chapterList(parseHtml(r.text(), host(url)));
  {
    // Older Madara (the path endpoint failed): POST admin-ajax with the manga's post id.
    var idEl = doc.selectFirst("[data-post], #manga-chapters-holder, input.rating-post-id");
    var id = idEl && (idEl.attr("data-post") || idEl.attr("data-id") || idEl.attr("value"));
    if (id) {
      var r2 = fetch(host(SITE + "/wp-admin/admin-ajax.php"), { method: "POST", headers: UA, body: { action: "manga_get_chapters", manga: id } });
      if (r2.ok) list = chapterList(parseHtml(r2.text(), host(url)));
    }
  }
  return list;
}

function cleanGenres(list) {
  var out = [];
  list.forEach(function (g) { g = clean(g); if (g && out.indexOf(g) < 0) out.push(g); });
  return out;
}

function mapStatus(s) {
  s = String(s || "").toLowerCase().replace(/[^a-z]/g, "");
  if (s === "ongoing") return "Ongoing";
  if (s === "completed" || s === "end") return "Completed";
  if (s === "onhold") return "Hiatus";
  if (s === "canceled" || s === "cancelled") return "Dropped";
  return "Unknown";
}

module.exports = {
  id: SITE_CONFIG.id,
  name: NAME,
  nsfw: !!SITE_CONFIG.nsfw,
  version: "1.1.0",
  site: SITE,
  lang: SITE_CONFIG.lang || "en",
  api: 3,
  contentType: "manga",
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of " + NAME + " if it moves to a new domain (default " + SITE + "). Your library is kept; the chapter pages are served by the site itself, so they follow this address too." }
  ],
  rateLimitMs: 600,

  filters: {
    categories: [{ label: "Any status", value: "" }].concat(opts(STATUSES)),
    orderBys: opts(ORDERS)
  },

  browseNovels: function (page, f) {
    f = f || {};
    if (f.category) return search("", page, { status: f.category, order: f.orderBy || "views" });
    return catalog(page, f.orderBy || "views");
  },

  popularNovels: function (page) { return catalog(page, "views"); },

  searchNovels: function (query, page) { return search(query, page, {}); },

  parseNovel: function (url) {
    var doc = fetchPage(url);
    if (!doc) throw new Error(NAME + " series not found: " + url);
    var h1 = doc.selectFirst(".post-title h1");
    if (!h1) throw new Error("Not a " + NAME + " series page: " + url);
    h1.select("span").forEach(function (s) { s.remove(); }); // "HOT" / "NEW" badges
    var cover = imgUrl(doc.selectFirst(".summary_image img"));
    var desc = doc.selectFirst(".description-summary .summary__content") || doc.selectFirst(".summary__content");
    var summary = "";
    if (desc) {
      desc.select("h1, h2, h3, h4").forEach(function (h) { h.remove(); }); // "A brief description of ..." heading
      summary = desc.select("p").map(function (p) { return clean(p.text()); }).filter(function (t) { return t; }).join("\n\n") || clean(desc.text());
    }
    var genreText = field(doc, "genre");
    if (genreText) summary += (summary ? "\n\n" : "") + "Genres: " + genreText;
    var genreLinks = doc.select(".genres-content a").map(function (a) { return a.text(); });
    var genres = cleanGenres(genreLinks.length ? genreLinks : genreText.split(","));

    var chapters = loadChapters(doc, url);
    // Sites list newest first: oldest first for the app. Where every title carries a number, order by it
    // (stable), since some sites misplace a chapter in the list.
    chapters.reverse();
    if (chapters.every(function (c) { return c.number !== undefined; })) {
      chapters.forEach(function (c, i) { c.i = i; });
      chapters.sort(function (a, b) { return a.number - b.number || a.i - b.i; });
      chapters.forEach(function (c) { delete c.i; });
    }

    return {
      name: clean(h1.text()),
      cover: cover,
      author: field(doc, "author"),
      summary: summary,
      status: mapStatus(field(doc, "status")),
      genres: genres,
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var doc = fetchPage(url);
    if (!doc) throw new Error(NAME + " chapter not found: " + url);
    var pages = [];
    doc.select(IMG_SELECTOR).forEach(function (img) {
      var u = imgUrl(img);
      if (u && /^https?:/i.test(u) && !isJunkPage(img, u) && pages.indexOf(u) < 0) pages.push(u);
    });
    if (!pages.length) throw new Error(NAME + " returned no pages for this chapter (it may be locked)");
    return { headers: { "User-Agent": "NovelForge", "Referer": siteBase() + "/" }, pages: pages };
  }
};
