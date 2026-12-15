// Writers' Scans (https://writerscans.com), a small scanlation group. Needs NovelForge plugin API 3 (manga sources).
//
// The site is server-rendered HTML with no JSON API. /series/ lists the whole catalogue on one page (about 30
// series; the site ignores its q parameter, so search filters titles and alternative titles here), a series page
// lists its chapters newest first, and a chapter page carries one uid per page image, served from cdn.meowing.org
// without any headers. Chapters the site marks as paid (id="paid-chapter") are left out.

var SITE = "https://writerscans.com";
var CDN = "https://cdn.meowing.org/uploads/";
var UA = { "User-Agent": "NovelForge" };
var PAGE_SIZE = 30;

function html(path) {
  var r = fetch(SITE + path, { headers: UA });
  if (!r.ok) throw new Error("Writers' Scans HTTP " + r.status + " for " + path);
  return r.text();
}

var catalogue = null;
function allSeries() {
  if (catalogue) return catalogue;
  var out = parseHtml(html("/series/"), SITE).select("button[data-status]").map(function (b) {
    var a = b.selectFirst("a[href^=/series/]");
    var bg = /url\(([^)]+)\)/.exec(b.html());
    if (!a) return null;
    return { name: b.attr("alt"), search: (b.attr("alt") + " " + b.attr("title")).toLowerCase(),
      item: { name: b.attr("alt"), url: SITE + a.attr("href"), cover: bg ? bg[1].replace(/&amp;/g, "&") : "" } };
  }).filter(function (x) { return x && x.name; });
  if (!out.length) throw new Error("Writers' Scans catalogue not found; the site layout may have changed");
  catalogue = out;
  return out;
}

function paged(list, page) {
  return list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(function (x) { return x.item; });
}

// The text of the box that follows a "Author"/"Status" label.
function field(doc, label) {
  var span = doc.select("span").filter(function (s) { return s.text().trim() === label; })[0];
  var box = span && span.parent() && span.parent().next();
  return box ? box.text().trim() : "";
}

module.exports = {
  id: "writerscans",
  name: "Writers' Scans",
  version: "1.0.0",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  rateLimitMs: 400,

  popularNovels: function (page) { return paged(allSeries(), page); },

  searchNovels: function (query, page) {
    var q = String(query || "").trim().toLowerCase();
    if (!q) return [];
    return paged(allSeries().filter(function (x) { return x.search.indexOf(q) >= 0; }), page);
  },

  parseNovel: function (url) {
    var m = /\/series\/([0-9a-f]+)/i.exec(String(url));
    if (!m) throw new Error("not a Writers' Scans series URL: " + url);
    var doc = parseHtml(html("/series/" + m[1] + "/"), SITE);
    var h1 = doc.selectFirst("h1");
    if (!h1) throw new Error("Writers' Scans: series page not recognised; the site layout may have changed");
    var syn = doc.selectFirst("#expand_content p");
    var summary = syn ? parseHtml(syn.html().replace(/<br\s*\/?>/gi, "@@NL@@"), SITE).text().replace(/\s*@@NL@@\s*/g, "\n").trim() : "";
    var cover = /--photoURL:url\(([^)]+)\)/.exec(doc.html());

    var chapters = doc.select("#chapters a[href^=/chapter/]").filter(function (a) { return a.attr("id") !== "paid-chapter"; }).map(function (a) {
      var name = (a.attr("title") || "").trim() || "Chapter";
      var n = /(\d+(?:\.\d+)?)/.exec(name);
      var ch = { name: name, url: SITE + a.attr("href") };
      if (n) ch.number = parseFloat(n[1]);
      return ch;
    });
    chapters.reverse(); // the site lists newest first

    var st = field(doc, "Status").toLowerCase();
    return {
      name: h1.text().trim(),
      cover: cover ? cover[1].replace(/&amp;/g, "&") : "",
      author: field(doc, "Author"),
      summary: summary,
      status: st === "ongoing" ? "Ongoing" : st === "completed" ? "Completed" : st === "hiatus" ? "Hiatus" : "Unknown",
      genres: doc.select('a[href*="/series/?genre="]').map(function (a) { return a.text().replace(/,\s*$/, "").trim(); }).filter(function (g) { return g; }),
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var m = /\/chapter\/([0-9a-f]+-[0-9a-f]+)/i.exec(String(url));
    if (!m) throw new Error("not a Writers' Scans chapter URL: " + url);
    var doc = parseHtml(html("/chapter/" + m[1] + "/"), SITE);
    var pages = doc.select("#pages img[uid]").map(function (i) { return CDN + i.attr("uid"); });
    if (!pages.length) throw new Error("Writers' Scans returned no pages for this chapter");
    return { headers: UA, pages: pages };
  }
};
