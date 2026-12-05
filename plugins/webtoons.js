// WEBTOON English (https://www.webtoons.com/en), HTML only. Needs NovelForge plugin API 3 (manga sources).
//
// Covers official free WEBTOON Originals and Canvas. Lists come from the public ranking, search
// and episode-list pages (no mobile or signed API). Episodes are read from the public viewer
// page (img[data-url]); an episode with no images (paid, Daily Pass or fast-pass locked, or
// otherwise unavailable) is skipped from the list when it is marked locked and fails with a
// clear message if opened anyway. Nothing is bypassed.
//
// Notes: the image host (webtoon-phinf.pstatic.net) answers 403 without
// "Referer: https://www.webtoons.com/", so parseChapter returns that header. Each series list page
// shows 10 episodes, so a long series costs one request per 10 episodes (paced by rateLimitMs).
// Some titles are mature; the site may hide some from signed-out visitors.

var SITE = "https://www.webtoons.com";
var BASE = SITE + "/en";
var HEADERS = { "Referer": SITE + "/" };
var PER_PAGE = 10;       // episodes per list page
var MAX_PAGES = 120;     // safety bound (1200 episodes) when the site gives no episode count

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

function html(url) { return fetchHtml(url, { headers: HEADERS }); }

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
  doc.select("ul.webtoon_list li a, ul.challenge_lst li a, ul.card_lst li a").forEach(function (a) {
    var href = a.absUrl("href") || a.attr("href") || "";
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
  version: "1.0.0",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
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
    var cnt = doc.selectFirst(".episode_count");
    var total = cnt ? parseInt(cnt.text().replace(/[^0-9]/g, ""), 10) : 0;
    var pages = total ? Math.min(Math.ceil(total / PER_PAGE) + 1, MAX_PAGES) : MAX_PAGES;

    var byNo = {}, order = [];
    function take(d) {
      var added = 0;
      d.select("li._episodeItem").forEach(function (li) {
        var a = li.selectFirst("a.detail_list_link, a");
        var n = li.attr("data-episode-no");
        if (!a || !n || byNo[n]) return;
        // Skip locked episodes (Daily Pass, fast pass, coins). Public ones carry none of these markers.
        if (/class="[^"]*(lock|coin|fast_?pass|daily_?pass|paywall_ep)/i.test(li.outerHtml())) return;
        var s = li.selectFirst(".subj");
        byNo[n] = { name: s ? s.text().trim() : "Episode " + n, url: a.absUrl("href") || a.attr("href"), number: parseInt(n, 10) };
        order.push(n);
        added++;
      });
      return added;
    }
    take(doc);
    for (var p = 2; p <= pages; p++) {
      if (take(html(base + "&page=" + p)) === 0) break;
    }
    var chapters = order.map(function (n) { return byNo[n]; });
    chapters.sort(function (x, y) { return x.number - y.number; });

    return {
      name: name ? name.text().trim() : "",
      cover: og ? clean(og.attr("content")) : null,
      author: authors.join(", "),
      summary: sum ? sum.text().trim() : "",
      status: status,
      genres: genres,
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var doc = html(String(url));
    var pages = [];
    doc.select("#_imageList img[data-url], img._images[data-url]").forEach(function (img) {
      var u = img.attr("data-url");
      if (u && pages.indexOf(u) < 0) pages.push(u);
    });
    if (!pages.length) throw new Error("This episode has no readable images (it may be locked, paid or removed).");
    return { headers: HEADERS, pages: pages };
  }
};
