// Wuxiaspot — web novel aggregator (WuxiaWorld-style engine).
//
//   novel   wxs_<slug>            https://www.wuxiaspot.com/novel/<slug>.html
//   chapter wxs_<slug>_<number>   https://www.wuxiaspot.com/novel/<slug>_<number>.html
//
// The first 100 chapters are on the novel page; the rest come from
// /e/extend/fy.php?page=<n>&wjm=<slug> (100 per page, page 1 = chapters 101-200).

var SITE = "https://www.wuxiaspot.com";

// Site address (mirror pattern): library ids and URLs stay on SITE; fetches use the address from
// settings and links read back from the mirror are mapped to SITE again.
function base() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
function host(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(SITE) === 0 ? b + u.slice(SITE.length) : u; }
function canon(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(b) === 0 ? SITE + u.slice(b.length) : u; }

var HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.5"
};
var MAX_CHAPTER_PAGES = 80; // 8,000 chapters of titles; beyond that chapters are numbered only

// No Referer header: the site answers 403 to chapter requests that carry one.
function get(url, init) {
  try {
    var h = {};
    for (var k in HEADERS) h[k] = HEADERS[k];
    var o = { headers: h };
    if (init) for (var i in init) o[i] = init[i];
    var r = fetch(host(url), o);
    if (!r.ok) {
      console.error("Request failed: " + r.status + " " + url);
      return null;
    }
    return parseHtml(r.text(), host(url));
  } catch (e) {
    console.error("fetch error: " + e.message);
    return null;
  }
}

function text(n) { return n ? n.text().trim() : ""; }

/** .../some-novel.html -> some-novel */
function slugOf(url) {
  var s = String(url).split("?")[0].split("#")[0];
  s = s.substring(s.lastIndexOf("/") + 1);
  return s.replace(/\.html$/, "");
}

function parseList(doc) {
  var out = [], seen = {};
  doc.select("li.novel-item").forEach(function (li) {
    var a = li.selectFirst("a[href*=/novel/]");
    if (!a) return;
    var href = canon(a.absUrl("href"));
    var slug = slugOf(href);
    if (!slug || seen[slug]) return;
    var t = text(li.selectFirst("h4.novel-title")) || a.attr("title");
    if (!t) return;
    var img = li.selectFirst("img");
    var cover = img ? (img.attr("data-src") || img.attr("src")) : null;
    if (cover && cover.indexOf("placeholder") >= 0) cover = null;
    if (cover && cover.indexOf("/") === 0) cover = SITE + cover;
    var author = text(li.selectFirst(".novel-stats span.text1row"));
    seen[slug] = true;
    out.push({ id: "wxs_" + slug, name: t, url: href, author: author || "Unknown", cover: cover, summary: "" });
  });
  return out;
}

function chaptersFrom(doc, slug, into) {
  doc.select("ul.chapter-list > li > a").forEach(function (a) {
    var m = /_(\d+)\.html/.exec(a.attr("href") || "");
    if (!m) return;
    var n = parseInt(m[1], 10);
    var title = text(a.selectFirst(".chapter-title")) || a.text().trim();
    into.push({ id: "wxs_" + slug + "_" + n, number: n, name: title, url: SITE + "/novel/" + slug + "_" + n + ".html" });
  });
}

function uniqueTrimmed(list) {
  var out = [];
  list.forEach(function (g) { g = String(g == null ? "" : g).replace(/\s+/g, " ").trim(); if (g && out.indexOf(g) < 0) out.push(g); });
  return out;
}

module.exports = {
  id: "wuxiaspot",
  name: "Wuxiaspot",
  version: "1.0.1",
  site: SITE,
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of Wuxiaspot if it moves to a new domain (default https://www.wuxiaspot.com). Your library is kept." }
  ],
  lang: "en",

  filters: {
    orderBys: [
      { label: "Most Popular", value: "onclick" },
      { label: "Latest Updates", value: "newstime" }
    ]
  },

  browseNovels: function (page, f) {
    var doc = get(SITE + "/list/all/all-" + (f.orderBy || "onclick") + "-" + Math.max(0, page - 1) + ".html");
    return doc ? parseList(doc) : [];
  },

  popularNovels: function (page) {
    return module.exports.browseNovels(page, { category: null, orderBy: null, tag: null });
  },

  // The site searches with a POST that redirects to the result page.
  searchNovels: function (query) {
    var doc = get(SITE + "/e/search/index.php", {
      method: "POST",
      headers: (function () {
        var h = {};
        for (var k in HEADERS) h[k] = HEADERS[k];
        h["Content-Type"] = "application/x-www-form-urlencoded";
        return h;
      })(),
      body: encodeForm({ show: "title", tempid: "1", tbname: "news", keyboard: query })
    });
    return doc ? parseList(doc) : [];
  },

  parseNovel: function (url) {
    var doc = get(url);
    if (!doc) return null;
    var slug = slugOf(url);
    var title = text(doc.selectFirst("h1.novel-title"));
    if (!title) return null;

    var cover = doc.selectFirst(".fixed-img img");
    var coverUrl = cover ? (cover.attr("data-src") || cover.attr("src")) : null;
    if (coverUrl && coverUrl.indexOf("/") === 0) coverUrl = SITE + coverUrl;

    var total = 0, status = "Unknown";
    doc.select(".header-stats > span").forEach(function (s) {
      var label = text(s.selectFirst("small")).toLowerCase();
      var val = text(s.selectFirst("strong"));
      if (label === "chapters") total = parseInt(val.replace(/[^0-9]/g, ""), 10) || 0;
      if (label === "status") status = /complete/i.test(val) ? "Completed" : /ongoing/i.test(val) ? "Ongoing" : "Unknown";
    });

    var chapters = [];
    chaptersFrom(doc, slug, chapters);
    var pages = Math.min(MAX_CHAPTER_PAGES, Math.ceil(total / 100));
    for (var p = 1; p < pages; p++) {
      var part = get(SITE + "/e/extend/fy.php?page=" + p + "&wjm=" + slug);
      if (!part) break;
      chaptersFrom(part, slug, chapters);
    }
    // Past the paged range (or if paging failed) the numbering is still predictable.
    var last = chapters.length ? chapters[chapters.length - 1].number : 0;
    for (var n = last + 1; n <= total && pages >= MAX_CHAPTER_PAGES; n++) {
      chapters.push({ id: "wxs_" + slug + "_" + n, number: n, name: "Chapter " + n, url: SITE + "/novel/" + slug + "_" + n + ".html" });
    }

    var summary = doc.selectFirst("#info .summary .content");
    if (summary) summary.select(".author-novels").forEach(function (n) { n.remove(); });
    var paras = summary ? summary.html().split(/<br\s*\/?>/i).map(function (s) { return parseHtml(s).selectFirst("body").text().trim(); }) : [];

    return {
      id: "wxs_" + slug,
      name: title,
      author: text(doc.selectFirst("[itemprop=author]")) || "Unknown",
      cover: coverUrl,
      summary: paras.filter(function (s) { return s; }).join("\n\n"),
      status: status,
      genres: uniqueTrimmed(doc.select("div.categories a.property-item").map(function (a) { return a.text(); })),
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var doc = get(url);
    if (!doc) return null;
    var content = doc.selectFirst("div.chapter-content");
    if (!content) return null;
    content.select("script, style, ins, iframe, .ads, div[align=center]").forEach(function (n) { n.remove(); });
    var out = content.select("p").map(function (p) { return p.text().trim(); }).filter(function (s) { return s.length > 0; });
    if (!out.length) {
      out = content.html().split(/<br\s*\/?>/i).map(function (s) { return parseHtml(s).selectFirst("body").text().trim(); })
        .filter(function (s) { return s.length > 0; });
    }
    return out.length ? paragraphsToHtml(out) : null;
  }
};
