// Arkhaven Comics (https://www.arkhaven.com), free webcomics. Needs NovelForge plugin API 3 (manga sources).
//
// The site is a Next.js app with no public JSON API, but every page embeds its data in the streamed
// "self.__next_f.push" script chunks (the React Server Components payload). The sidebar chunk on any page lists
// the whole catalogue (title, rating, views, cover), a series page lists its episodes, and an episode page
// carries the page images (media.arkhaven.com, no headers needed). Search filters the catalogue by title.
// Only the comics sections (Arkhaven Comics, Indie Comics) are listed; the novels and Chinese-language sections
// are left out. Series rated "adult" are hidden unless the Include mature comics setting is on.

var SITE = "https://www.arkhaven.com";
var PAGE_SIZE = 30;
var UA = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36" };

// The decoded RSC payload of a page: all pushed string chunks joined.
function rsc(url) {
  var r = fetch(url, { headers: UA });
  if (!r.ok) throw new Error("Arkhaven HTTP " + r.status + " for " + url);
  var html = r.text(), out = "", m;
  var re = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g;
  while ((m = re.exec(html))) out += JSON.parse('"' + m[1] + '"');
  return out;
}

function str(s) { return JSON.parse('"' + s + '"'); }

var catalogue = null;
function allSeries() {
  if (catalogue) return catalogue;
  var s = rsc(SITE + "/");
  var start = s.indexOf('"browseData"');
  var roots = [], re = /"key":"([a-z-]+)","label"/g, m;
  re.lastIndex = start;
  while ((m = re.exec(s))) { if (roots.length && roots[0].key === m[1]) break; roots.push({ key: m[1], at: m.index }); }
  var seen = {}, out = [];
  roots.forEach(function (root, i) {
    if (root.key !== "arkhaven-comics" && root.key !== "indie-comics") return;
    var seg = s.substring(root.at, i + 1 < roots.length ? roots[i + 1].at : s.length);
    var it = /"rating":"([a-z-]+)","title":"((?:[^"\\]|\\.)*)","href":"([^"]+)"[^}]*?"views":(\d+)[^}]*?"coverUrl":"([^"]+)"/g, x;
    while ((x = it.exec(seg))) {
      if (seen[x[3]] || x[3].indexOf("/null/") >= 0) continue;
      seen[x[3]] = true;
      out.push({ name: str(x[2]), url: SITE + x[3], cover: x[5], adult: x[1] === "adult", views: parseInt(x[4], 10) });
    }
  });
  if (!out.length) throw new Error("Arkhaven catalogue not found; the site layout may have changed");
  catalogue = out;
  return out;
}

function list(query, page) {
  var mature = prefs.get("mature", false), q = String(query || "").toLowerCase();
  var all = allSeries().filter(function (c) { return (mature || !c.adult) && (!q || c.name.toLowerCase().indexOf(q) >= 0); });
  if (!q) all.sort(function (a, b) { return b.views - a.views; });
  return all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(function (c) { return { name: c.name, url: c.url, cover: c.cover }; });
}

module.exports = {
  id: "arkhaven",
  name: "Arkhaven Comics",
  version: "1.0.0",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  nsfw: true,
  rateLimitMs: 400,

  preferences: [
    { key: "mature", type: "switch", title: "Include mature comics", default: false,
      summary: "Show series rated adult. Off by default." }
  ],

  popularNovels: function (page) { return list("", page); },

  searchNovels: function (query, page) { return list(query, page); },

  parseNovel: function (url) {
    url = String(url).replace(/[?#].*$/, "");
    var s = rsc(url);
    var t = /"alt":"((?:[^"\\]|\\.)*) series cover"/.exec(s);
    var cover = /"alt":"[^"]*series cover","className":"[^"]*","height":\d+,"src":"([^"]+)"/.exec(s);
    var author = /author avatar[\s\S]*?leading-tight break-words","children":"((?:[^"\\]|\\.)*)"/.exec(s);
    var desc = /"children":"Description"\}\],\["\$","div",null,\{"className":"[^"]*","children":"((?:[^"\\]|\\.)*)"/.exec(s);
    var g = /arkhaven\.com\/comics\/([^\/]+)\//.exec(url) || /\/comics\/([^\/]+)\//.exec(url);

    var chapters = [], seen = {};
    var re = /"href":"(\/comics\/[^"\/]+\/[^"\/]+\/(\d+)-[^"]*)"[\s\S]{0,1500}?"children":"((?:[^"\\]|\\.)*)"\}\],\["\$","p",null,\{"className":"[^"]*","children":"Episode # (\d+)"/g, m;
    while ((m = re.exec(s))) {
      if (seen[m[1]]) continue;
      seen[m[1]] = true;
      chapters.push({ name: str(m[3]), url: SITE + m[1], number: parseInt(m[4], 10) });
    }
    chapters.sort(function (a, b) { return a.number - b.number; });

    if (!t || !chapters.length) throw new Error("Arkhaven series page not recognised; the site layout may have changed");
    return {
      name: str(t[1]),
      cover: cover ? cover[1] : null,
      author: author ? str(author[1]) : "",
      summary: desc ? str(desc[1]) : "",
      status: "Unknown",
      genres: g ? [g[1].replace(/-/g, " ").replace(/^./, function (c) { return c.toUpperCase(); })] : [],
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var r = fetch(String(url), { headers: UA });
    if (!r.ok) throw new Error("Arkhaven HTTP " + r.status + " for " + url);
    var html = r.text(), pages = [], seen = {}, ep = null, m;
    var re = /https:\/\/media\.arkhaven\.com\/comics\/series\/[0-9a-f-]+\/episode\/([0-9a-f-]+)\/images\/([0-9a-f-]{36}[^"\\ ]*?)-1080w\.webp/g;
    while ((m = re.exec(html))) {
      if (ep === null) ep = m[1];
      if (m[1] !== ep || seen[m[2]]) continue;
      seen[m[2]] = true;
      pages.push(m[0]);
    }
    if (!pages.length) throw new Error("This Arkhaven episode has no readable images.");
    return { headers: { "Referer": SITE + "/" }, pages: pages };
  }
};
