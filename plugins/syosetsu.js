// Syosetsu (ncode.syosetu.com): Japanese original web novels.
// Rankings and search live on yomou.syosetu.com; novels and chapters on
// ncode.syosetu.com. Novel18 (the adult site) is not covered.
//
// Novel url   https://ncode.syosetu.com/<ncode>/
// Chapter url https://ncode.syosetu.com/<ncode>/<n>/ (a short story is its own chapter)

var SITE = "https://ncode.syosetu.com";
var YOMOU = "https://yomou.syosetu.com";

// Site address (mirror pattern): library ids and URLs stay on SITE; fetches use the address from
// settings and links read back from the mirror are mapped to SITE again.
function base() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
function host(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(SITE) === 0 ? b + u.slice(SITE.length) : u; }
function canon(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(b) === 0 ? SITE + u.slice(b.length) : u; }

// A desktop User-Agent: the site serves a different (smartphone) layout to the default one.
var HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  "Accept-Language": "ja,en;q=0.5"
};

function clean(s) { return String(s || "").replace(/\s+/g, " ").trim(); }
function get(url) { return fetchHtml(host(url), { headers: HEADERS }); }

function ncode(url) {
  var m = /syosetu\.com\/(n[0-9a-z]+)/i.exec(String(url));
  return m ? m[1].toLowerCase() : "";
}
function novelUrl(code) { return SITE + "/" + code + "/"; }

function rankList(path, page) {
  var doc = get(YOMOU + path + (page > 1 ? "?p=" + page : ""));
  var out = [];
  doc.select(".p-ranklist-item").forEach(function (it) {
    var a = it.selectFirst(".p-ranklist-item__title a");
    if (!a) return;
    var code = ncode(a.attr("href"));
    if (!code) return;
    var au = it.selectFirst(".p-ranklist-item__author");
    var syn = it.selectFirst(".p-ranklist-item__synopsis");
    out.push({ name: clean(a.text()), url: novelUrl(code), author: au ? clean(au.text()) : null, summary: syn ? syn.text().trim() : "" });
  });
  return out;
}

function search(query, order, page) {
  var doc = get(YOMOU + "/search.php?" + encodeForm({ word: query, order: order || "hyoka", p: String(page || 1) }));
  var out = [];
  doc.select(".searchkekka_box").forEach(function (b) {
    var a = b.selectFirst("a.tl");
    if (!a) return;
    var code = ncode(a.attr("href"));
    if (!code) return;
    var au = b.selectFirst("a[href*='mypage.syosetu.com']");
    var ex = b.selectFirst(".ex");
    out.push({ name: clean(a.text()), url: novelUrl(code), author: au ? clean(au.text()) : null, summary: ex ? ex.text().trim() : "" });
  });
  return out;
}

var GENRES = [["Romance (isekai)", "101"], ["Romance (real world)", "102"], ["High fantasy", "201"], ["Low fantasy", "202"],
  ["Literary", "301"], ["Human drama", "302"], ["History", "303"], ["Mystery", "304"], ["Horror", "305"], ["Action", "306"],
  ["Comedy", "307"], ["VR games", "401"], ["Space", "402"], ["Sci-fi", "403"], ["Panic", "404"], ["Fairy tale", "9901"],
  ["Poetry", "9902"], ["Essay", "9903"], ["Other", "9999"]];

module.exports = {
  id: "syosetsu",
  name: "Syosetsu",
  version: "1.0.0",
  site: SITE,
  api: 2,
  lang: "ja",
  rateLimitMs: 500,
  stripCredits: false,
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of Syosetsu if it moves to a new domain (default https://ncode.syosetu.com). Your library is kept." }
  ],

  filters: {
    categories: [{ label: "All genres", value: "" }].concat(GENRES.map(function (g) { return { label: g[0], value: g[1] }; })),
    orderBys: [
      { label: "Ranking: daily", value: "daily" },
      { label: "Ranking: weekly", value: "weekly" },
      { label: "Ranking: monthly", value: "monthly" },
      { label: "Ranking: quarterly", value: "quarter" },
      { label: "Ranking: yearly", value: "yearly" },
      { label: "Ranking: all time", value: "total" }
    ],
    tags: []
  },

  browseNovels: function (page, f) {
    var period = (f && f.orderBy) || "daily";
    var genre = f && f.category;
    if (genre) return rankList("/rank/genrelist/type/" + period + "_" + genre + "/", page);
    return rankList("/rank/list/type/" + period + "_total/", page);
  },

  popularNovels: function (page) {
    return rankList("/rank/list/type/daily_total/", page);
  },

  searchNovels: function (query, page) {
    return search(query, "hyoka", page);
  },

  parseNovel: function (url) {
    var code = ncode(url);
    var first = novelUrl(code);
    var doc = get(first);
    var title = doc.selectFirst("h1.p-novel__title");
    var author = doc.selectFirst(".p-novel__author a");
    var summary = doc.selectFirst("#novel_ex");
    var chapters = [];

    var collect = function (d) {
      d.select(".p-eplist__sublist a.p-eplist__subtitle").forEach(function (a) {
        chapters.push({ name: clean(a.text()), url: canon(a.absUrl("href")), number: chapters.length + 1 });
      });
    };
    collect(doc);
    if (chapters.length > 0) {
      // The episode list is paged by 100.
      var last = doc.selectFirst("a.c-pager__item--last");
      var m = last ? /[?&]p=(\d+)/.exec(last.attr("href") || "") : null;
      var pages = Math.min(m ? parseInt(m[1], 10) : 1, 80);
      for (var p = 2; p <= pages; p++) collect(get(first + "?p=" + p));
    } else if (doc.selectFirst(".p-novel__text")) {
      // A short story: the page itself is the only chapter.
      chapters.push({ name: title ? clean(title.text()) : code, url: first, number: 1 });
    }
    return {
      name: title ? clean(title.text()) : code,
      cover: null,
      author: author ? clean(author.text()) : null,
      summary: summary ? summary.text().trim() : "",
      status: "Unknown",
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var doc = get(url);
    var body = doc.selectFirst(".js-novel-text.p-novel__text:not(.p-novel__text--preface):not(.p-novel__text--afterword)");
    if (!body) throw new Error("Chapter text not found");
    var out = [];
    // Furigana readings would be read out between the characters; keep the base text only.
    body.select("rt, rp").forEach(function (n) { n.remove(); });
    body.select("p").forEach(function (p) {
      var t = p.text().replace(/ /g, " ").replace(/\s+$/, "");
      // Keep the leading ideographic space of Japanese paragraphs out; the reader indents itself.
      t = t.replace(/^[　 ]+/, "");
      if (t.trim()) out.push(t);
    });
    if (out.length === 0) throw new Error("Chapter text is empty");
    return paragraphsToHtml(out);
  }
};
