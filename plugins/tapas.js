// Tapas (https://tapas.io), free English webcomics. Needs NovelForge plugin API 3 (manga sources).
//
// Lists come from the JSON endpoint the site's own pages call (story-api.tapas.io, "genre" landing for the free
// Community comics, popular or newest episode); search reads the public search page (HTML). A series' episode
// list comes from tapas.io/series/{id}/episodes (JSON, 20 per request) and only free, published episodes are
// kept: Wait-Until-Free, early-access and paid episodes (free=false, must_pay or scheduled) are skipped, never
// bypassed. No login is used. Episode pages carry the images as img.content__img[data-src]; the image URLs are
// signed by the site and expire after a while, so they are read when a chapter is opened.
// Mature series are not listed (the site hides them from signed-out visitors).

var SITE = "https://tapas.io";
var API = "https://story-api.tapas.io/cosmos/api/v1/landing/genre";
var MAX_EPISODE_REQUESTS = 100;

// The site serves a different (mobile) layout to phone user agents; the selectors below are for the desktop one.
var DESKTOP = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9" };

function html(url) { return fetchHtml(url, { headers: DESKTOP }); }

function getJson(url) {
  var r = fetch(url, { headers: { "User-Agent": DESKTOP["User-Agent"], "Accept": "application/json", "X-Requested-With": "XMLHttpRequest" } });
  if (!r.ok) throw new Error("Tapas HTTP " + r.status + " for " + url);
  return r.json();
}

function seriesId(url) {
  var m = /series\/(\d+)/.exec(String(url));
  if (m) return m[1];
  var doc = html(String(url).replace(/[?#].*$/, "").replace(/\/info$/, "") + "/info");
  var meta = doc.selectFirst("meta[name=twitter:app:url:googleplay]");
  m = meta && /series\/(\d+)/.exec(meta.attr("content"));
  if (!m) throw new Error("not a Tapas series URL: " + url);
  return m[1];
}

function listing(sort, page) {
  var d = getJson(API + "?category_type=COMMUNITY_COMIC&subtab_id=34&sort_option=" + sort + "&size=40&page=" + (page - 1));
  var items = (d.data && d.data.items) || [];
  return items.filter(function (i) { return i.languageCode === "EN" && !i.mature; }).map(function (i) {
    var c = i.assetProperty && (i.assetProperty.bookCoverImage || i.assetProperty.thumbnailImage);
    return { name: i.title, url: SITE + "/series/" + i.seriesId + "/info", cover: c ? c.path + ".png" : null };
  });
}

module.exports = {
  id: "tapas",
  name: "Tapas",
  version: "1.0.0",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  rateLimitMs: 400,

  filters: {
    orderBys: [{ label: "Popular", value: "POPULAR" }, { label: "Newest episode", value: "NEWEST_EPISODE" },
      { label: "Newest series", value: "NEWEST_SERIES" }]
  },

  popularNovels: function (page) { return listing("POPULAR", page); },

  browseNovels: function (page, f) { return listing((f && f.orderBy) || "POPULAR", page); },

  searchNovels: function (query, page) {
    var doc = html(SITE + "/search?t=COMICS&q=" + encodeURIComponent(query) + (page > 1 ? "&pageNumber=" + page : ""));
    var out = [], seen = {};
    doc.select("li.search-item-wrap").forEach(function (li) {
      var a = li.selectFirst("a.thumb-wrap");
      var t = li.selectFirst("p.title a");
      var img = li.selectFirst("img");
      var id = a && a.attr("data-series-id");
      if (!id || seen[id] || !t) return;
      seen[id] = true;
      out.push({ name: t.text().trim(), url: SITE + "/series/" + id + "/info", cover: img ? img.absUrl("src") : null });
    });
    return out;
  },

  parseNovel: function (url) {
    var id = seriesId(url);
    var doc = html(SITE + "/series/" + id + "/info");
    var title = doc.selectFirst(".info__right p.title, p.title");
    var og = doc.selectFirst("meta[property=og:image]");
    var desc = doc.selectFirst(".description__body");
    var genres = [];
    doc.select(".info-detail__row a.genre-btn").forEach(function (g) {
      var t = g.text().trim();
      if (t && genres.indexOf(t) < 0) genres.push(t);
    });
    var authors = [];
    doc.select(".creator a.creator__item").forEach(function (a) {
      var t = a.text().trim();
      if (t && authors.indexOf(t) < 0) authors.push(t);
    });

    var chapters = [], seen = {};
    for (var p = 1; p <= MAX_EPISODE_REQUESTS; p++) {
      var d = getJson(SITE + "/series/" + id + "/episodes?page=" + p + "&sort=OLDEST&max_limit=20").data;
      var eps = (d && d.episodes) || [];
      eps.forEach(function (e) {
        // Free, published, not behind a wait or a payment.
        if (!e.free || e.must_pay || e.scheduled || seen[e.id]) return;
        seen[e.id] = true;
        chapters.push({ name: e.title || "Episode " + e.scene, url: SITE + "/episode/" + e.id, number: e.scene || chapters.length + 1 });
      });
      if (!eps.length || !d.pagination || !d.pagination.has_next) break;
    }

    return {
      name: title ? title.text().trim() : "",
      cover: og ? og.attr("content") : null,
      author: authors.join(", "),
      summary: desc ? desc.text().trim() : "",
      status: "Unknown",
      genres: genres,
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var doc = html(String(url));
    var pages = [];
    doc.select("img.content__img[data-src]").forEach(function (img) {
      var u = img.attr("data-src");
      if (u && pages.indexOf(u) < 0) pages.push(u);
    });
    if (!pages.length) throw new Error("This Tapas episode has no readable images (it may be locked, paid or removed).");
    return { headers: { "Referer": SITE + "/" }, pages: pages };
  }
};
