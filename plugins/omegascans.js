// Omega Scans (https://omegascans.org), via its public JSON API (https://api.omegascans.org).
// Needs NovelForge plugin API 3 (manga sources). Adult-leaning catalogue.
//
// Endpoints: /query (list + search), /series/{slug} (details), /chapter/query (chapter list),
// /chapter/{series}/{chapter} (page images). Priced chapters are skipped (never listed). The image
// host needs no Referer. Novels the site lists in the same catalogue are filtered out.

var SITE = "https://omegascans.org";
var API = "https://api.omegascans.org";

// API address setting: this plugin only talks to the site's JSON API, so the setting changes the API
// base. Novel and chapter URLs stay on SITE, so the library is unaffected.
function apiBase() {
  var d = String(prefs.get("domain", API) || "").trim().replace(/\/+$/, "");
  if (!d) return API;
  if (!/^https?:\/\//i.test(d)) d = "https://" + d;
  return d;
}
var PER_PAGE = 20;
var UA = { "User-Agent": "NovelForge", "Accept": "application/json" };

function api(path, params) {
  var q = [];
  Object.keys(params || {}).forEach(function (k) {
    var v = params[k];
    if (v == null || v === "") return;
    q.push(encodeURIComponent(k) + "=" + encodeURIComponent(v));
  });
  var r = fetch(apiBase() + path + (q.length ? "?" + q.join("&") : ""), { headers: UA });
  if (r.status === 429) throw new Error("Omega Scans is rate limiting this connection (HTTP 429). Wait a minute and retry.");
  if (!r.ok) throw new Error("Omega Scans HTTP " + r.status + " for " + path);
  return r.json();
}

function slugOf(url) {
  var m = /\/series\/([^\/?#]+)/.exec(String(url));
  if (!m) throw new Error("not an Omega Scans series URL: " + url);
  return m[1];
}

function isNovel(p) { return String(p.series_type || "").toLowerCase() === "novel"; }

function item(p) { return { name: p.title, url: SITE + "/series/" + p.series_slug, cover: p.thumbnail || null }; }

function text(html) {
  return parseHtml("<div>" + String(html || "").replace(/\n/g, "<br>") + "</div>").text().replace(/ /g, " ").trim();
}

function list(page, params) {
  params.perPage = PER_PAGE;
  params.page = page;
  var d = api("/query", params);
  return (d.data || []).filter(function (p) { return !isNovel(p); }).map(item);
}

module.exports = {
  id: "omegascans",
  name: "Omega Scans",
  version: "1.0.0",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  nsfw: true,
  preferences: [
    { key: "domain", type: "text", title: "API address", default: API,
      summary: "Address of the Omega Scans data server (default https://api.omegascans.org). Change it if the site moves to a new domain; your library is kept. Cover and page image servers are unchanged." }
  ],
  rateLimitMs: 400,

  filters: {
    orderBys: [
      { label: "Most viewed", value: "total_views" }, { label: "Latest update", value: "latest" },
      { label: "Newest", value: "created_at" }, { label: "Title", value: "title" }
    ],
    tags: [
      { label: "Any status", value: "" }, { label: "Ongoing", value: "Ongoing" },
      { label: "Completed", value: "Completed" }, { label: "Dropped", value: "Dropped" }
    ]
  },

  browseNovels: function (page, f) {
    f = f || {};
    var by = f.orderBy || "total_views";
    return list(page, { orderBy: by, order: by === "title" ? "asc" : "desc", status: f.tag || "" });
  },

  popularNovels: function (page) {
    return list(page, { orderBy: "total_views", order: "desc" });
  },

  searchNovels: function (query, page) {
    return list(page, { query_string: String(query || "").trim() });
  },

  parseNovel: function (url) {
    var slug = slugOf(url);
    var p = api("/series/" + encodeURIComponent(slug));
    if (!p || !p.id) throw new Error("Omega Scans returned no series for " + slug);
    if (isNovel(p)) throw new Error("This is a novel, not a comic");

    var raw = [];
    for (var pg = 1; pg <= 10; pg++) {
      var d = api("/chapter/query", { series_id: p.id, perPage: 500, page: pg });
      raw = raw.concat(d.data || []);
      if (!d.meta || pg >= d.meta.last_page) break;
    }
    var chapters = [];
    raw.forEach(function (c) {
      if (c.price > 0) return; // paid chapters are never listed
      var n = parseFloat(String(c.chapter_name).replace(/^[^0-9]*/, ""));
      var name = c.chapter_name + (c.chapter_title && String(c.chapter_title).trim() ? " - " + String(c.chapter_title).trim() : "");
      var ch = { name: name, url: SITE + "/series/" + slug + "/" + c.chapter_slug };
      if (!isNaN(n)) ch.number = n;
      if (c.created_at) ch.date = c.created_at;
      chapters.push({ ch: ch, n: isNaN(n) ? -1 : n, i: chapters.length });
    });
    chapters.sort(function (a, b) { return a.n - b.n || a.i - b.i; });

    var genres = [];
    (p.tags || []).forEach(function (g) { if (g.name && genres.indexOf(g.name) < 0) genres.push(g.name); });

    var summary = text(p.description);
    if (p.alternative_names) summary += (summary ? "\n\n" : "") + "Alternative names: " + p.alternative_names;
    if (genres.length) summary += (summary ? "\n\n" : "") + "Genres: " + genres.join(", ");

    return {
      name: p.title,
      cover: p.thumbnail || null,
      author: [p.author, p.studio].filter(function (x, i, a) { return x && a.indexOf(x) === i; }).join(", "),
      summary: summary,
      status: p.status === "Ongoing" || p.status === "Completed" ? p.status : p.status === "Dropped" ? "Dropped" : "Unknown",
      genres: genres,
      chapters: chapters.map(function (x) { return x.ch; })
    };
  },

  parseChapter: function (url) {
    var m = /\/series\/([^\/?#]+)\/([^\/?#]+)/.exec(String(url));
    if (!m) throw new Error("not an Omega Scans chapter URL: " + url);
    var c = api("/chapter/" + encodeURIComponent(m[1]) + "/" + encodeURIComponent(m[2])).chapter;
    if (!c) throw new Error("Omega Scans returned no chapter");
    var imgs = (c.chapter_data && c.chapter_data.images) || [];
    if (!imgs.length) throw new Error("Omega Scans returned no pages for this chapter (it may be locked)");
    return { headers: { "User-Agent": "NovelForge" }, pages: imgs.map(function (x) { return String(x).replace(/ /g, "%20"); }) };
  }
};
