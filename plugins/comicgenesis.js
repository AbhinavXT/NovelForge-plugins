// Comic Genesis (http://www.comicgenesis.com, formerly KeenSpace), a free host for user-made webcomics, mostly in
// English. Needs NovelForge plugin API 3 (manga sources).
//
// The site is plain http (its https certificate does not match). Each comic lives on its own subdomain
// ({name}.comicgenesis.com) and most use the same layout: the front page shows the latest strip (img src
// /comics/YYYYMMDD.ext), strips are pages /d/YYYYMMDD.html, and a small month calendar links that month's strips
// plus a three-letter link (JUL, AUG...) to the previous month. The chapter list is built by walking those month
// links back to the first strip (one request per month), one chapter per strip.
// Comics with a hand-made layout (no calendar) only get the strips linked from their front page (first, previous,
// latest), and a strip whose page has no /comics/ image fails with a message.
//
// Lists: the home page's "pogs" feed (/pog.php, a random set of 17 comics, page 1 only) is the popular list, and
// search is the site's live title search (/search.php?q=, 3+ letters, page 1 only). Comics hosted on other
// domains are skipped. The site has no maturity flag, so the plugin is marked nsfw.

var SITE = "http://www.comicgenesis.com";
var MAX_MONTHS = 300;

function html(url) { return fetchHtml(url); }

function origin(url) {
  var m = /^https?:\/\/([a-z0-9-]+)\.comicgenesis\.com/i.exec(String(url));
  if (!m || m[1].toLowerCase() === "www") throw new Error("not a Comic Genesis comic URL: " + url);
  return "http://" + m[1].toLowerCase() + ".comicgenesis.com";
}

// Comics from a pog/search XML fragment: <a href="http://x.comicgenesis.com"><img src alt|title="Title by Author">
function listing(doc) {
  var out = [], seen = {};
  doc.select("a[href]").forEach(function (a) {
    if (!/^https?:\/\/[a-z0-9-]+\.comicgenesis\.com\/?$/i.test(a.attr("href")) || /\/\/www\./i.test(a.attr("href"))) return;
    var o = origin(a.attr("href"));
    var img = a.selectFirst("img");
    var label = (img && (img.attr("alt") || img.attr("title"))) || a.attr("alt") || "";
    var name = label.replace(/ by [^]*$/, "").trim();
    if (!name || seen[o]) return;
    seen[o] = true;
    out.push({ name: name, url: o + "/", cover: img && /pog/i.test(img.attr("src")) ? img.absUrl("src") : null });
  });
  return out;
}

function dayLinks(doc, base, into) {
  var month = null;
  doc.select("a[href]").forEach(function (a) {
    var m = /\/d\/(\d{8})\.html/.exec(a.attr("href"));
    if (!m) return;
    into[m[1]] = true;
    if (/^[A-Z]{3}$/.test(a.text().trim())) month = base + "/d/" + m[1] + ".html";
  });
  return month;
}

module.exports = {
  id: "comicgenesis",
  name: "Comic Genesis",
  version: "1.0.0",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  nsfw: true,
  rateLimitMs: 400,

  popularNovels: function (page) {
    return page > 1 ? [] : listing(html(SITE + "/pog.php?pogs=17"));
  },

  searchNovels: function (query, page) {
    if (page > 1 || String(query).trim().length < 3) return [];
    return listing(html(SITE + "/search.php?q=" + encodeURIComponent(query)));
  },

  parseNovel: function (url) {
    var base = origin(url);
    var doc = html(base + "/");
    var days = {};
    var img = doc.selectFirst("img[src*=/comics/]");
    var d = img ? /\/comics\/(\d{8})/.exec(img.attr("src")) : null;
    if (d) days[d[1]] = true;
    var next = dayLinks(doc, base, days), seenMonth = {};
    for (var i = 0; next && !seenMonth[next] && i < MAX_MONTHS; i++) {
      seenMonth[next] = true;
      next = dayLinks(html(next), base, days);
    }
    var title = doc.selectFirst("title");
    var t = title ? title.text() : "";
    var host = base.replace(/^http:\/\//, "").replace(/\.comicgenesis\.com$/, "");
    var by = /copy;?\s*\d{4}\s*(.+)$/.exec(t);
    var desc = doc.selectFirst("meta[name=description]");
    var chapters = Object.keys(days).sort().map(function (k, n) {
      return { name: k.slice(0, 4) + "-" + k.slice(4, 6) + "-" + k.slice(6), url: base + "/d/" + k + ".html", number: n + 1 };
    });
    return {
      name: t.indexOf(" - ") > 0 ? t.slice(0, t.indexOf(" - ")).trim() : host,
      cover: null,
      author: by ? by[1].trim() : "",
      summary: desc ? desc.attr("content").trim() : "",
      status: "Unknown",
      genres: [],
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var pages = [];
    html(String(url)).select("img[src*=/comics/]").forEach(function (img) {
      var u = img.absUrl("src");
      if (u && pages.indexOf(u) < 0) pages.push(u);
    });
    if (!pages.length) throw new Error("This Comic Genesis page has no /comics/ image (the comic may use a custom layout).");
    return { headers: { "Referer": origin(url) + "/" }, pages: pages };
  }
};
