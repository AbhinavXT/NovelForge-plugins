// EzManga (https://ezmanga.org), via its public JSON API (https://vapi.ezmanga.org).
// Generated from templates/coinapi.js; edit the template, then regenerate
// (node templates/coinapi-gen.js). Per-site settings are the SITE_CONFIG block below.
// Template for the Angular + REST manga engine behind Qi Manga (Qi Scans) and EzManga, manhwa, manhua and manga.
// Needs NovelForge plugin API 3 (manga sources). The sites' HTML pages sit behind a Cloudflare check, but the
// public JSON API their own front end calls does not, so this reads only that API:
//   - list:    GET <api>/api/v1/series?page=N&perPage=20&sort=popular|latest|newest[&status=..][&type=..]
//   - search:  GET <api>/api/v1/series/search?q=..&page=N
//   - details: GET <api>/api/v1/series/<slug>           (description is HTML)
//   - chapters GET <api>/api/v1/series/<slug>/chapters?perPage=100&page=N   (newest first, paged)
//   - pages:   GET <api>/api/v1/series/<slug>/chapters/<chapterSlug>   (images[].url, in order)
// Chapters that cost coins (requiresPurchase) are never listed and never bypassed. Everything site-specific
// is in SITE_CONFIG.

// SITE_CONFIG_BEGIN
var SITE_CONFIG = {
  id: "ezmanga",
  name: "EzManga",
  site: "https://ezmanga.org",
  api: "https://vapi.ezmanga.org",
  lang: "en",
  nsfw: false,
  rateLimitMs: 400
};
// SITE_CONFIG_END

var SITE = SITE_CONFIG.site;
var API = SITE_CONFIG.api;
var NAME = SITE_CONFIG.name;
var PER_PAGE = 20;
var UA = { "User-Agent": "NovelForge", "Accept": "application/json" };
var STATUS = { ONGOING: "Ongoing", COMPLETED: "Completed", HIATUS: "Hiatus", CANCELLED: "Dropped", DROPPED: "Dropped" };

// API address setting: this plugin only talks to the site's JSON API, so the setting changes the API base.
// Series and chapter URLs stay on SITE, so the library is unaffected.
function apiBase() {
  var d = String(prefs.get("domain", API) || "").trim().replace(/\/+$/, "");
  if (!d) return API;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}

function api(path, params) {
  var q = [];
  Object.keys(params || {}).forEach(function (k) {
    var v = params[k];
    if (v == null || v === "") return;
    q.push(encodeURIComponent(k) + "=" + encodeURIComponent(v));
  });
  var r = fetch(apiBase() + "/api/v1" + path + (q.length ? "?" + q.join("&") : ""), { headers: UA });
  if (r.status === 404) return null;
  if (r.status === 429) throw new Error(NAME + " is rate limiting this connection (HTTP 429). Wait a minute and retry.");
  if (!r.ok) throw new Error(NAME + " HTTP " + r.status + " for " + path);
  return r.json();
}

function clean(s) { return String(s || "").replace(/\s+/g, " ").trim(); }

function slugOf(url) {
  var m = /\/series\/([^\/?#]+)/.exec(String(url));
  if (!m) throw new Error("not a " + NAME + " series URL: " + url);
  return decodeURIComponent(m[1]);
}

function item(s) {
  return { name: clean(s.title), url: SITE + "/series/" + encodeURIComponent(s.slug).replace(/%21/g, "!").replace(/%27/g, "'"), cover: s.cover || null };
}

function list(page, params) {
  params.page = page;
  params.perPage = PER_PAGE;
  var d = api(params.q != null ? "/series/search" : "/series", params);
  return d && d.data ? d.data.map(item) : [];
}

function plain(html) {
  var doc = parseHtml("<div>" + String(html || "") + "</div>");
  var paras = doc.select("p").map(function (p) { return clean(p.text()); }).filter(function (t) { return t; });
  return paras.length ? paras.join("\n\n") : clean(doc.text());
}

function titleCase(s) { s = String(s || ""); return s ? s.charAt(0) + s.substring(1).toLowerCase() : ""; }

module.exports = {
  id: SITE_CONFIG.id,
  name: NAME,
  version: SITE_CONFIG.version || "1.0.0",
  site: SITE,
  lang: SITE_CONFIG.lang || "en",
  api: 3,
  contentType: "manga",
  nsfw: !!SITE_CONFIG.nsfw,
  preferences: [
    { key: "domain", type: "text", title: "API address", default: API,
      summary: "Address of the " + NAME + " data server (default " + API + "). Change it if the site moves to a new domain; your library is kept. Cover and page image servers are unchanged." }
  ],
  rateLimitMs: SITE_CONFIG.rateLimitMs || 400,

  filters: {
    categories: [
      { label: "Any type", value: "" }, { label: "Manhwa", value: "MANHWA" },
      { label: "Manhua", value: "MANHUA" }, { label: "Manga", value: "MANGA" }
    ],
    orderBys: [
      { label: "Popular", value: "popular" }, { label: "Latest update", value: "latest" }, { label: "Newest", value: "newest" }
    ],
    tags: [
      { label: "Any status", value: "" }, { label: "Ongoing", value: "ONGOING" },
      { label: "Completed", value: "COMPLETED" }, { label: "Hiatus", value: "HIATUS" }
    ]
  },

  browseNovels: function (page, f) {
    f = f || {};
    return list(page, { sort: f.orderBy || "popular", type: f.category || "", status: f.tag || "" });
  },

  popularNovels: function (page) { return list(page, { sort: "popular" }); },

  searchNovels: function (query, page) {
    return list(page, { q: String(query || "").trim() });
  },

  parseNovel: function (url) {
    var slug = slugOf(url);
    var s = api("/series/" + encodeURIComponent(slug));
    if (!s || !s.title) throw new Error(NAME + " series not found: " + url);

    var raw = [];
    for (var page = 1; page <= 40; page++) {
      var d = api("/series/" + encodeURIComponent(slug) + "/chapters", { perPage: 100, page: page });
      if (!d || !d.data) break;
      raw = raw.concat(d.data);
      if (!d.next) break;
    }
    var seen = {};
    var chapters = [];
    raw.forEach(function (c) {
      if (c.requiresPurchase || (c.publishStatus && c.publishStatus !== "PUBLIC") || seen[c.slug]) return;
      seen[c.slug] = true;
      var n = parseFloat(c.number);
      var title = clean(c.title);
      var name = "Chapter " + (c.number != null ? c.number : c.slug) + (title && title !== String(c.number) ? " - " + title : "");
      var ch = { name: name, url: SITE + "/series/" + encodeURIComponent(slug) + "/" + c.slug };
      if (!isNaN(n)) ch.number = n;
      if (c.createdAt) ch.date = c.createdAt;
      chapters.push({ ch: ch, n: isNaN(n) ? -1 : n, i: chapters.length });
    });
    chapters.sort(function (a, b) { return a.n - b.n || b.i - a.i; }); // the API lists newest first
    chapters = chapters.map(function (x) { return x.ch; });

    var genres = [];
    var t = titleCase(s.type);
    if (t) genres.push(t);
    (s.genres || []).forEach(function (g) { if (g && g.name && genres.indexOf(g.name) < 0) genres.push(g.name); });
    var summary = plain(s.description);
    if (s.alternativeTitles) summary += (summary ? "\n\n" : "") + "Alternative names: " + clean(s.alternativeTitles);
    if (genres.length) summary += (summary ? "\n\n" : "") + "Genres: " + genres.join(", ");

    return {
      name: clean(s.title),
      cover: s.cover || null,
      author: [s.author, s.artist].map(clean).filter(function (x, i, a) { return x && x !== "n/a" && a.indexOf(x) === i; }).join(", "),
      summary: summary,
      status: STATUS[s.status] || "Unknown",
      genres: genres,
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var m = /\/series\/([^\/?#]+)\/([^\/?#]+)/.exec(String(url));
    if (!m) throw new Error("not a " + NAME + " chapter URL: " + url);
    var c = api("/series/" + m[1] + "/chapters/" + m[2]);
    if (!c) throw new Error(NAME + " chapter not found: " + url);
    if (c.requiresPurchase) throw new Error("This chapter is locked on " + NAME);
    var imgs = (c.images || []).slice().sort(function (a, b) {
      return (a.order == null ? 1e9 : a.order) - (b.order == null ? 1e9 : b.order);
    });
    var pages = imgs.map(function (x) { return String(x.url).replace(/ /g, "%20"); }).filter(function (u) { return /^https?:\/\//i.test(u); });
    if (!pages.length) throw new Error(NAME + " returned no pages for this chapter");
    return { headers: { "User-Agent": "NovelForge" }, pages: pages };
  }
};
