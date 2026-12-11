// Flame Comics (https://flamecomics.xyz), manhwa/manhua, via the site's Next.js data routes
// (/_next/data/{buildId}/...json). Needs NovelForge plugin API 3 (manga sources).
//
// The buildId changes with every deploy of the site, so it is read at runtime from the home page's
// __NEXT_DATA__ (once, then cached; a 404 on a data route re-reads it). Nothing is fetched at load.
// Routes used: browse.json (the whole catalogue, searched and paged here), series/{id}.json
// (details and chapter list), series/{id}/{token}.json (page names). Images come from
// cdn.flamecomics.xyz and need no Referer. Sends the honest User-Agent "NovelForge".

var SITE = "https://flamecomics.xyz";

// Site address (mirror pattern): library URLs stay on SITE; only the fetches below use the address from settings.
function base() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
var CDN = "https://cdn.flamecomics.xyz/uploads/images/series/";
var UA = { "User-Agent": "NovelForge" };
var PAGE_SIZE = 20;

var buildId = null;
var browseCache = null; // the catalogue, valid for the current buildId

function readBuildId() {
  var html = fetchText(base() + "/", { headers: UA });
  var m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  var id = m && JSON.parse(m[1]).buildId;
  if (!id) throw new Error("Flame Comics: could not find the site build id");
  buildId = id;
  browseCache = null;
  return id;
}

// path: "browse" or "series/2"; query: string without "?" or "".
function data(path, query) {
  for (var attempt = 0; attempt < 2; attempt++) {
    var id = (attempt === 0 && buildId) || readBuildId();
    var r = fetch(base() + "/_next/data/" + id + "/" + path + ".json" + (query ? "?" + query : ""), { headers: UA });
    if (r.status === 404 && attempt === 0) continue; // stale build id after a deploy
    if (!r.ok) throw new Error("Flame Comics HTTP " + r.status + " for " + path);
    return r.json().pageProps;
  }
}

function normalize(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, ""); }

function stamp(v) { return v == null || v === "" ? "" : "?" + v; }

function cover(s) { return CDN + s.series_id + "/" + s.cover + stamp(s.last_edit); }

function item(s) { return { name: s.title, url: SITE + "/series/" + s.series_id, cover: cover(s) }; }

function seriesId(url) {
  var m = /\/series\/(\d+)/.exec(String(url));
  if (!m) throw new Error("not a Flame Comics series URL: " + url);
  return m[1];
}

function paged(all, page) {
  var start = (page - 1) * PAGE_SIZE;
  return all.slice(start, start + PAGE_SIZE).map(item);
}

function catalogue() {
  if (!browseCache) browseCache = (data("browse").series || []).filter(function (s) { return s.series_id != null; });
  var all = browseCache.slice();
  all.sort(function (a, b) { return (a.popularityRank == null ? 1e9 : a.popularityRank) - (b.popularityRank == null ? 1e9 : b.popularityRank); });
  return all;
}

function plain(html) {
  if (!html) return "";
  var node = parseHtml("<div>" + html + "</div>");
  var parts = node.select("p").map(function (p) { return p.text(); }).filter(function (t) { return t; });
  return parts.length ? parts.join("\n\n") : node.text();
}

var STATUS = { ongoing: "Ongoing", completed: "Completed", hiatus: "Hiatus", dropped: "Dropped" };

function uniqueTrimmed(list) {
  var out = [];
  list.forEach(function (g) { g = String(g == null ? "" : g).replace(/\s+/g, " ").trim(); if (g && out.indexOf(g) < 0) out.push(g); });
  return out;
}

module.exports = {
  id: "flamecomics",
  name: "Flame Comics",
  version: "1.1.1",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of Flame Comics if it moves to a new domain (default https://flamecomics.xyz). Your library is kept; the image server is unchanged." }
  ],
  rateLimitMs: 500,

  filters: {
    categories: [
      { label: "Any type", value: "" }, { label: "Manhwa", value: "Manhwa" },
      { label: "Manhua", value: "Manhua" }, { label: "Manga", value: "Manga" }
    ],
    orderBys: [{ label: "Popular", value: "popular" }, { label: "A-Z", value: "title" }, { label: "Most liked", value: "likes" }],
    tags: []
  },

  browseNovels: function (page, f) {
    f = f || {};
    var all = catalogue();
    if (f.category) all = all.filter(function (s) { return s.type === f.category; });
    if (f.orderBy === "title") all.sort(function (a, b) { return a.title < b.title ? -1 : a.title > b.title ? 1 : 0; });
    else if (f.orderBy === "likes") all.sort(function (a, b) { return (b.likes || 0) - (a.likes || 0); });
    return paged(all, page);
  },

  popularNovels: function (page) {
    return paged(catalogue(), page);
  },

  searchNovels: function (query, page) {
    var q = normalize(query).trim();
    if (!q) return [];
    return paged(catalogue().filter(function (s) { return normalize(s.title).indexOf(q) >= 0; }), page);
  },

  parseNovel: function (url) {
    var id = seriesId(url);
    var p = data("series/" + id, "id=" + id);
    var s = p.series;
    var summary = plain(s.description);
    var alts = (s.altTitles || []).map(function (a) { return String(a).trim(); }).filter(function (a) { return a; });
    if (alts.length) summary += (summary ? "\n\n" : "") + "Alternative names: " + alts.join(", ");
    var genres = [s.type].concat(s.tags || []).filter(function (g) { return g; });
    if (genres.length) summary += (summary ? "\n\n" : "") + "Genres: " + genres.join(", ");
    var names = [];
    (s.author || []).concat(s.artist || []).forEach(function (n) { if (n && names.indexOf(n) < 0) names.push(n); });

    // The site lists newest first; reading order is oldest first, so reverse the list as is.
    var chapters = (p.chapters || []).map(function (c) {
      var n = parseFloat(c.chapter);
      var label = isNaN(n) ? String(c.chapter == null ? "" : c.chapter).trim() : String(n).replace(/\.0+$/, "");
      var name = label ? "Chapter " + label : "Chapter";
      if (c.title && String(c.title).trim()) name += " - " + String(c.title).trim();
      var ch = { name: name, url: SITE + "/series/" + id + "/" + c.token };
      if (!isNaN(n)) ch.number = n;
      return ch;
    });
    chapters.reverse();

    return {
      name: s.title,
      cover: cover(s),
      author: names.join(", "),
      summary: summary,
      status: STATUS[String(s.status).toLowerCase()] || "Unknown",
      genres: uniqueTrimmed(genres),
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var m = /\/series\/(\d+)\/([0-9a-f]+)/i.exec(String(url));
    if (!m) throw new Error("not a Flame Comics chapter URL: " + url);
    var ch = data("series/" + m[1] + "/" + m[2], "id=" + m[1] + "&token=" + m[2]).chapter;
    var images = ch.images || {};
    var keys = Object.keys(images).sort(function (a, b) { return Number(a) - Number(b); });
    if (!keys.length) throw new Error("Flame Comics returned no pages for this chapter");
    var base = CDN + m[1] + "/" + m[2] + "/";
    return {
      headers: { "User-Agent": "NovelForge" },
      pages: keys.map(function (k) { return base + images[k].name + stamp(ch.release_date); })
    };
  }
};
