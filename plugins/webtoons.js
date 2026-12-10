// WEBTOON English (https://www.webtoons.com/en). Needs NovelForge plugin API 3 (manga sources).
//
// Covers official free WEBTOON Originals and Canvas (Canvas list pages come in two layouts, both are read). Lists come from the public ranking, search
// and series pages (HTML). The episode list comes from the unsigned JSON endpoint the mobile site
// itself calls (m.webtoons.com/api/v1/{webtoon|canvas}/{titleNo}/episodes), which returns every
// readable episode in one request (pageSize=1000, followed by a cursor only if a series is longer).
// It lists only episodes a signed-out visitor can read, so paid, Daily Pass and fast-pass
// episodes are not included (a series that went Daily Pass, like Lore Olympus, shows just its free
// episodes). Episodes are read from the public viewer page (img[data-url]); one with no images
// fails with a clear message. Nothing is signed or bypassed.
//
// Notes: the image host (webtoon-phinf.pstatic.net) answers 403 without
// "Referer: https://www.webtoons.com/", so parseChapter returns that header.
// Some titles are mature; the site may hide some from signed-out visitors.

var SITE = "https://www.webtoons.com";
var BASE = SITE + "/en";

// Site address (mirror pattern): library URLs stay on SITE; pages are fetched from the address in settings
// and links read back from it are mapped to SITE again. The mobile episode API host (m.webtoons.com) and
// the image host are not remapped.
function siteBase() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
function host(url) { var b = siteBase(), u = String(url); return b !== SITE && u.indexOf(SITE) === 0 ? b + u.slice(SITE.length) : u; }
function canon(url) { var b = siteBase(), u = String(url); return b !== SITE && u.indexOf(b) === 0 ? SITE + u.slice(b.length) : u; }
function headers() { return { "Referer": siteBase() + "/" }; }
var MOBILE = "https://m.webtoons.com";
var PAGE_SIZE = 1000;    // episodes per API request
var MAX_REQUESTS = 6;    // safety bound on cursor follow-ups

// "path|kind": ranking pages hold 30 titles; the Canvas "all" list is paginated.
var CATEGORIES = [
  { label: "Trending", value: "ranking/trending" },
  { label: "Popular", value: "ranking/popular" },
  { label: "Originals ranking", value: "ranking/originals" },
  { label: "Canvas ranking", value: "ranking/canvas" },
  { label: "Canvas (by popularity)", value: "canvas/list?genreTab=ALL&sortOrder=MANA" },
  { label: "Canvas (latest updates)", value: "canvas/list?genreTab=ALL&sortOrder=UPDATE" },
  { label: "Originals: Monday", value: "originals/monday?sortOrder=MANA" },
  { label: "Originals: Tuesday", value: "originals/tuesday?sortOrder=MANA" },
  { label: "Originals: Wednesday", value: "originals/wednesday?sortOrder=MANA" },
  { label: "Originals: Thursday", value: "originals/thursday?sortOrder=MANA" },
  { label: "Originals: Friday", value: "originals/friday?sortOrder=MANA" },
  { label: "Originals: Saturday", value: "originals/saturday?sortOrder=MANA" },
  { label: "Originals: Sunday", value: "originals/sunday?sortOrder=MANA" },
  { label: "Originals: Completed", value: "originals/complete?sortOrder=MANA" }
];

function html(url) { return fetchHtml(host(url), { headers: headers() }); }

function withPage(path, page) {
  if (page <= 1) return BASE + "/" + path;
  return BASE + "/" + path + (path.indexOf("?") < 0 ? "?" : "&") + "page=" + page;
}

function titleNo(url) {
  var m = /[?&]title_no=(\d+)/.exec(String(url));
  if (!m) throw new Error("not a WEBTOON series URL: " + url);
  return m[1];
}

function clean(u) { return u ? String(u).replace(/\?type=.*$/, "") : null; }

// Cards on ranking/search/list pages: <a href=".../list?title_no=N"> with .title/.subj and an img.
function cards(doc) {
  var out = [], seen = {};
  doc.select("ul.webtoon_list li a, ul.challenge_lst li a, .challenge_lst li a, a.challenge_item, ul.card_lst li a").forEach(function (a) {
    var href = canon(a.absUrl("href") || a.attr("href") || "");
    var m = /^(.*\/list\?title_no=\d+)/.exec(href);
    if (!m || seen[m[1]]) return;
    var t = a.selectFirst(".title, .subj");
    var img = a.selectFirst("img");
    var name = t ? t.text() : (img ? img.attr("alt") : "");
    if (!name) return;
    seen[m[1]] = true;
    out.push({ name: name, url: m[1], cover: img ? clean(img.absUrl("src") || img.attr("src")) : null });
  });
  return out;
}

// Free episodes via the public mobile JSON endpoint: one request normally, a cursor only for very long series.
function episodes(no, kind) {
  var out = [], seen = {}, cursor = 0;
  for (var i = 0; i < MAX_REQUESTS; i++) {
    var r = fetch(MOBILE + "/api/v1/" + kind + "/" + no + "/episodes?pageSize=" + PAGE_SIZE + (cursor ? "&cursor=" + cursor : ""),
      { headers: { "Referer": MOBILE + "/" } });
    if (!r.ok) return out;
    var d = r.json();
    var list = d && d.success && d.result && d.result.episodeList;
    if (!list || !list.length) break;
    list.forEach(function (e) {
      if (seen[e.episodeNo] || !e.viewerLink) return;
      seen[e.episodeNo] = true;
      out.push({
        name: e.episodeTitle || "Episode " + e.episodeNo,
        url: String(e.viewerLink).indexOf("http") === 0 ? e.viewerLink : SITE + e.viewerLink,
        number: e.episodeNo
      });
    });
    cursor = d.result.nextCursor;
    if (!cursor) break;
  }
  return out;
}

function slice(list, page, n) { return list.slice((page - 1) * n, page * n); }

function listPage(path, page) {
  if (path.indexOf("canvas/list") === 0) return cards(html(withPage(path, page)));
  // Ranking and weekday pages are single pages with up to ~150 titles: page through them locally.
  if (page > 1 && path.indexOf("ranking/") === 0) return [];
  var all = cards(html(BASE + "/" + path));
  return path.indexOf("ranking/") === 0 ? all : slice(all, page, 30);
}

module.exports = {
  id: "webtoons",
  name: "WEBTOON",
  version: "1.3.0",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of the WEBTOON website if it moves to a new domain (default https://www.webtoons.com). Your library is kept; the episode list server and image server are unchanged." }
  ],
  rateLimitMs: 400,

  filters: { categories: CATEGORIES },

  // Pages 1-3 are the Popular, Originals and Trending rankings (30 titles each); later pages
  // continue with the Canvas list by popularity.
  popularNovels: function (page) {
    var seq = ["ranking/popular", "ranking/originals", "ranking/trending"];
    if (page <= seq.length) return listPage(seq[page - 1], 1);
    return listPage("canvas/list?genreTab=ALL&sortOrder=MANA", page - seq.length);
  },

  browseNovels: function (page, f) {
    var c = (f && f.category) || "ranking/trending";
    return listPage(String(c), page);
  },

  searchNovels: function (query, page) {
    var q = encodeURIComponent(query);
    var a = cards(html(BASE + "/search/originals?keyword=" + q + (page > 1 ? "&page=" + page : "")));
    var b = cards(html(BASE + "/search/canvas?keyword=" + q + (page > 1 ? "&page=" + page : "")));
    return a.concat(b);
  },

  parseNovel: function (url) {
    var no = titleNo(url);
    var base = String(url).replace(/[?#].*$/, "") + "?title_no=" + no;
    var doc = html(base);
    var head = doc.selectFirst(".detail_header .info");
    var name = doc.selectFirst("h1.subj, h3.subj, .detail_header .subj");
    var genres = [];
    doc.select(".detail_header .info .genre").forEach(function (g) {
      var t = g.text().trim();
      if (t && genres.indexOf(t) < 0) genres.push(t);
    });
    var authors = [];
    var an = head ? head.select(".author_area a.author") : [];
    an.forEach(function (a) { var t = a.text().trim(); if (t) authors.push(t); });
    if (!authors.length && head) {
      var area = head.selectFirst(".author_area");
      if (area) { var o = area.ownText().replace(/\s+/g, " ").trim(); if (o) authors.push(o); }
    }
    var day = doc.selectFirst("#_asideDetail p.day_info");
    var dt = day ? day.text().toUpperCase() : "";
    var status = /COMPLETED|END/.test(dt) ? "Completed" : /UP|EVERY|HIATUS|DAILY/.test(dt) ? "Ongoing" : "Unknown";
    if (dt.indexOf("HIATUS") >= 0) status = "Hiatus";
    var sum = doc.selectFirst("#_asideDetail p.summary");
    var og = doc.selectFirst("meta[property=og:image]");
    var kind = /\/canvas\//.test(String(url)) ? "canvas" : "webtoon";
    var chapters = episodes(no, kind);
    if (!chapters.length) chapters = episodes(no, kind === "canvas" ? "webtoon" : "canvas");
    chapters.sort(function (x, y) { return x.number - y.number; });
    var summary = sum ? sum.text().trim() : "";
    if (genres.length) summary += (summary ? "\n\n" : "") + "Genres: " + genres.join(", ");

    return {
      name: name ? name.text().trim() : "",
      cover: og ? clean(og.attr("content")) : null,
      author: authors.join(", "),
      summary: summary,
      status: status,
      genres: genres,
      chapters: chapters
    };
  },

  // The "You may also like" block of the series page.
  relatedNovels: function (url) {
    var doc = html(String(url).replace(/[?#].*$/, "") + "?title_no=" + titleNo(url));
    var out = [], seen = {};
    doc.select(".detail_other ul.lst_type1 li a[href*=title_no]").forEach(function (a) {
      var m = /^(.*\/list\?title_no=\d+)/.exec(canon(a.absUrl("href")));
      var t = a.selectFirst(".subj");
      var img = a.selectFirst("img");
      if (!m || !t || seen[m[1]]) return;
      seen[m[1]] = true;
      out.push({ name: t.text().trim(), url: m[1], cover: img ? clean(img.absUrl("src")) : null });
    });
    return out;
  },

  parseChapter: function (url) {
    var doc = html(String(url));
    var pages = [];
    doc.select("#_imageList img[data-url], img._images[data-url]").forEach(function (img) {
      var u = img.attr("data-url");
      if (u && pages.indexOf(u) < 0) pages.push(u);
    });
    if (!pages.length) throw new Error("This episode has no readable images (it may be locked, paid or removed).");
    return { headers: headers(), pages: pages };
  }
};
