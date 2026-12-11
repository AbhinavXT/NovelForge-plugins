// Asura Scans (https://asurascans.com), manhwa/manhua, via its public JSON API (https://api.asurascans.com/api).
// Needs NovelForge plugin API 3 (manga sources).
//
// The site's HTML pages sit behind a Cloudflare challenge; the API host is open, so every call here
// goes to the API: /series (list, search, filters), /series/{slug} (details), /series/{slug}/chapters
// (all chapters in one call) and /series/{slug}/chapters/{number} (page images, served from
// cdn.asurascans.com, no Referer needed).
// Premium (paid or early-access) chapters are skipped: they are not listed, and if one is opened
// anyway the plugin reports it instead of trying to get around the lock. Chapters whose images are
// tile-scrambled (a premium-only scheme) are refused for the same reason.
// Sends the honest User-Agent "NovelForge".

var SITE = "https://asurascans.com";
var API = "https://api.asurascans.com/api";

// API address setting: this plugin only talks to the site's JSON API (the site's HTML is never fetched), so
// the setting changes the API base. Novel and chapter URLs stay on SITE, so the library is unaffected.
function apiBase() {
  var d = String(prefs.get("domain", API) || "").trim().replace(/\/+$/, "");
  if (!d) return API;
  if (!/^https?:\/\//i.test(d)) d = "https://" + d;
  if (!/\/api$/i.test(d)) d += "/api";
  return d;
}
var UA = { "User-Agent": "NovelForge", "Accept": "application/json" };
var PAGE_SIZE = 20; // the API caps "limit" at 20

var GENRES = [
  ["Action", "action"], ["Adventure", "adventure"], ["Comedy", "comedy"], ["Crazy MC", "crazy-mc"],
  ["Dark Fantasy", "dark-fantasy"], ["Demon", "demon"], ["Drama", "drama"], ["Dungeons", "dungeons"],
  ["Fantasy", "fantasy"], ["Game", "game"], ["Genius MC", "genius-mc"], ["Isekai", "isekai"],
  ["Magic", "magic"], ["Martial Arts", "martial-arts"], ["Regression", "regression"], ["Revenge", "revenge"]
];

var STATUS = { ongoing: "Ongoing", completed: "Completed", hiatus: "Hiatus", dropped: "Dropped", axed: "Dropped" };

function qs(params) {
  var out = [];
  Object.keys(params).forEach(function (k) {
    var v = params[k];
    if (v == null || v === "") return;
    out.push(encodeURIComponent(k) + "=" + encodeURIComponent(v));
  });
  return out.join("&");
}

function api(path, params) {
  var q = params ? qs(params) : "";
  var r = fetch(apiBase() + path + (q ? "?" + q : ""), { headers: UA });
  if (r.status === 429) throw new Error("Asura Scans is rate limiting this connection (HTTP 429). Wait a minute and retry.");
  if (!r.ok) throw new Error("Asura Scans HTTP " + r.status + " for " + path);
  return r.json();
}

function plain(html) {
  if (!html) return "";
  var node = parseHtml("<div>" + html + "</div>");
  var parts = node.select("p").map(function (p) { return p.text(); }).filter(function (t) { return t; });
  return parts.length ? parts.join("\n\n") : node.text();
}

function slugOf(url) {
  var m = /\/comics\/([^\/?#]+)/.exec(String(url));
  if (!m) throw new Error("not an Asura Scans series URL: " + url);
  return m[1];
}

// The site appends a random suffix to the public slug ("name-ce13e3a9"); the API takes the plain slug.
function item(s) {
  return { name: s.title, url: SITE + "/comics/" + s.slug, cover: s.cover || s.cover_url || null };
}

function list(page, extra) {
  var p = { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE };
  Object.keys(extra).forEach(function (k) { p[k] = extra[k]; });
  return (api("/series", p).data || []).map(item);
}

function uniqueTrimmed(list) {
  var out = [];
  list.forEach(function (g) { g = String(g == null ? "" : g).replace(/\s+/g, " ").trim(); if (g && out.indexOf(g) < 0) out.push(g); });
  return out;
}

module.exports = {
  id: "asurascans",
  name: "Asura Scans",
  version: "1.1.1",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  preferences: [
    { key: "domain", type: "text", title: "API address", default: API,
      summary: "Address of the Asura Scans data server (default https://api.asurascans.com/api). Change it if the site moves to a new domain; your library is kept. Cover and page image servers are unchanged." }
  ],
  rateLimitMs: 500,

  filters: {
    categories: [
      { label: "Any type", value: "" }, { label: "Manhwa", value: "manhwa" },
      { label: "Manhua", value: "manhua" }, { label: "Manga", value: "manga" }
    ],
    orderBys: [
      { label: "Popular", value: "popular" }, { label: "Latest update", value: "latest" },
      { label: "Rating", value: "rating" }, { label: "Newest", value: "update" }, { label: "A-Z", value: "title" }
    ],
    tags: [
      { label: "Any", value: "" },
      { label: "Status: Ongoing", value: "status:ongoing" }, { label: "Status: Completed", value: "status:completed" },
      { label: "Status: Hiatus", value: "status:hiatus" }, { label: "Status: Dropped", value: "status:dropped" }
    ].concat(GENRES.map(function (g) { return { label: g[0], value: g[1] }; }))
  },

  browseNovels: function (page, f) {
    f = f || {};
    var order = f.orderBy || "popular";
    var x = { sort: order, order: order === "title" ? "asc" : "desc" };
    if (f.category) x.type = f.category;
    var t = String(f.tag || "");
    if (t.indexOf("status:") === 0) x.status = t.substring(7);
    else if (t) x.genres = t;
    return list(page, x);
  },

  popularNovels: function (page) {
    return list(page, { sort: "popular", order: "desc" });
  },

  searchNovels: function (query, page) {
    return list(page, { search: query });
  },

  parseNovel: function (url) {
    var slug = slugOf(url);
    // The API sometimes wraps the body in {"data": ...} (and the series slug may carry the site's
    // "-xxxxxxxx" suffix), so unwrap defensively and retry once with the plain slug.
    function series(sl) {
      var r = api("/series/" + encodeURIComponent(sl));
      return r && (r.series || (r.data && r.data.series)) || null;
    }
    var s = series(slug);
    if (!s && /-[0-9a-f]{8}$/.test(slug)) { slug = slug.replace(/-[0-9a-f]{8}$/, ""); s = series(slug); }
    if (!s) throw new Error("Asura Scans returned no series for " + slug);
    var names = [];
    [s.author, s.artist].forEach(function (v) {
      String(v || "").split(",").forEach(function (n) {
        n = n.trim();
        if (n && n !== "-" && names.indexOf(n) < 0) names.push(n);
      });
    });
    var genres = (s.genres || []).map(function (g) { return g.name; });
    if (s.type) genres.unshift(s.type.charAt(0).toUpperCase() + s.type.substring(1));
    var summary = plain(s.description);
    var alts = (s.alt_titles || []).filter(function (a) { return a; });
    if (alts.length) summary += (summary ? "\n\n" : "") + "Alternative names: " + alts.join(", ");
    if (genres.length) summary += (summary ? "\n\n" : "") + "Genres: " + genres.join(", ");

    // Newest first from the API; reading order is oldest first. Premium chapters carry no pages: skipped.
    var chapters = (api("/series/" + encodeURIComponent(slug) + "/chapters").data || [])
      .filter(function (c) { return !c.is_premium && c.page_count !== 0; })
      .map(function (c) {
        var title = String(c.title == null ? "" : c.title).trim();
        var name = "Chapter " + c.number;
        if (title && title.toLowerCase() !== name.toLowerCase()) name += " - " + title;
        return { name: name, url: SITE + "/comics/" + slug + "/chapter/" + c.number, number: Number(c.number) };
      });
    chapters.sort(function (a, b) { return a.number - b.number; });

    return {
      name: s.title,
      cover: s.cover || null,
      author: names.join(", "),
      summary: summary,
      status: STATUS[s.status] || "Unknown",
      genres: uniqueTrimmed(genres),
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var m = /\/comics\/([^\/?#]+)\/chapter\/([^\/?#]+)/.exec(String(url));
    if (!m) throw new Error("not an Asura Scans chapter URL: " + url);
    var d = api("/series/" + encodeURIComponent(m[1]) + "/chapters/" + encodeURIComponent(m[2])).data;
    var ch = d && d.chapter;
    if (!ch) throw new Error("Asura Scans returned no chapter");
    if (ch.is_premium) throw new Error("This chapter is premium on Asura Scans and cannot be read here");
    var pages = ch.pages || [];
    if (!pages.length) throw new Error("Asura Scans returned no pages for this chapter");
    var urls = [];
    pages.forEach(function (p) {
      if (p.tiles && p.tiles.length) throw new Error("This chapter uses scrambled images (premium) and cannot be read here");
      urls.push(p.url);
    });
    return { headers: { "User-Agent": "NovelForge" }, pages: urls };
  }
};
