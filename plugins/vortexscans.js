// Vortex Scans (https://vortexscans.org), via its public JSON API (https://api.vortexscans.org/api).
// Needs NovelForge plugin API 3 (manga sources).
//
// Same API shape as Hive Toons (the "Iken" site engine): /api/query (list + search),
// /api/post (details), /api/chapters (chapter list), /api/chapter (page images).
// Locked, coin-priced and time-locked chapters are skipped (never listed). No Referer is
// needed for the images. Novels the site lists in the same catalog are filtered out.

var SITE = "https://vortexscans.org";
var API = "https://api.vortexscans.org";

// API address setting: this plugin only talks to the site's JSON API (the site's HTML is never fetched), so
// the setting changes the API base. Novel and chapter URLs stay on SITE, so the library is unaffected.
function apiBase() {
  var d = String(prefs.get("domain", API) || "").trim().replace(/\/+$/, "");
  if (!d) return API;
  if (!/^https?:\/\//i.test(d)) d = "https://" + d;
  return d;
}
var PER_PAGE = 20;
var UA = { "User-Agent": "NovelForge", "Accept": "application/json" };
var STATUS = { ONGOING: "Ongoing", COMING_SOON: "Ongoing", MASS_RELEASED: "Ongoing", COMPLETED: "Completed", CANCELLED: "Dropped", DROPPED: "Dropped" };

function api(path, params) {
  var q = [];
  Object.keys(params || {}).forEach(function (k) {
    var v = params[k];
    if (v == null || v === "") return;
    q.push(encodeURIComponent(k) + "=" + encodeURIComponent(v));
  });
  var r = fetch(apiBase() + path + (q.length ? "?" + q.join("&") : ""), { headers: UA });
  if (r.status === 429) throw new Error("Vortex Scans is rate limiting this connection (HTTP 429). Wait a minute and retry.");
  if (!r.ok) throw new Error("Vortex Scans HTTP " + r.status + " for " + path);
  return r.json();
}

function slugOf(url) {
  var m = /\/series\/([^\/?#]+)/.exec(String(url));
  if (!m) throw new Error("not a Vortex Scans series URL: " + url);
  return m[1];
}

function isNovel(p) { return p.isNovel === true || String(p.seriesType || "").toLowerCase() === "novel"; }

function item(p) { return { name: p.postTitle, url: SITE + "/series/" + p.slug, cover: p.featuredImage || null }; }

function locked(c) {
  return c.isLocked === true || c.isAccessible === false || c.isTimeLocked === true ||
    c.isPermanentlyLocked === true || c.isShortLinkLocked === true || (c.price > 0 && c.chapterPurchased !== true);
}

function text(html) {
  return parseHtml("<div>" + String(html || "").replace(/\n/g, "<br>") + "</div>").text().trim();
}

function list(page, params) {
  params.perPage = PER_PAGE;
  // Novels are filtered out; if that empties a non-empty page, look at the next one
  // (a few at most) so the app does not take the catalogue for finished.
  for (var tries = 0; tries < 3; tries++) {
    params.page = page + tries;
    var d = api("/api/query", params);
    var posts = d.posts || [];
    var out = posts.filter(function (p) { return !isNovel(p); }).map(item);
    if (out.length || !posts.length) return out;
  }
  return [];
}

module.exports = {
  id: "vortexscans",
  name: "Vortex Scans",
  version: "1.1.0",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  preferences: [
    { key: "domain", type: "text", title: "API address", default: API,
      summary: "Address of the Vortex Scans data server (default https://api.vortexscans.org). Change it if the site moves to a new domain; your library is kept. Cover and page image servers are unchanged." }
  ],
  rateLimitMs: 300,

  filters: {
    categories: [
      { label: "Any type", value: "" }, { label: "Manhwa", value: "MANHWA" },
      { label: "Manhua", value: "MANHUA" }, { label: "Manga", value: "MANGA" }
    ],
    orderBys: [
      { label: "Most viewed", value: "totalViews" }, { label: "Latest update", value: "lastChapterAddedAt" },
      { label: "Newest", value: "createdAt" }, { label: "Chapter count", value: "chaptersCount" },
      { label: "Title", value: "postTitle" }
    ],
    tags: [
      { label: "Any status", value: "" }, { label: "Ongoing", value: "ONGOING" },
      { label: "Completed", value: "COMPLETED" }, { label: "Dropped", value: "DROPPED" },
      { label: "Cancelled", value: "CANCELLED" }
    ]
  },

  browseNovels: function (page, f) {
    f = f || {};
    var by = f.orderBy || "totalViews";
    return list(page, {
      orderBy: by, orderDirection: by === "postTitle" ? "asc" : "desc",
      seriesType: f.category || "", seriesStatus: f.tag || ""
    });
  },

  popularNovels: function (page) {
    return list(page, { orderBy: "totalViews", orderDirection: "desc" });
  },

  searchNovels: function (query, page) {
    return list(page, { searchTerm: String(query || "").trim() });
  },

  parseNovel: function (url) {
    var slug = slugOf(url);
    var d = api("/api/post", { postSlug: slug });
    var p = d.post;
    if (!p) throw new Error("Vortex Scans returned no series for " + slug);
    if (isNovel(p)) throw new Error("This is a novel, not a comic");

    // The post's own chapter array can be empty; /api/chapters has the full list.
    var raw = api("/api/chapters", { postId: p.id }).post;
    raw = (raw && raw.chapters) || [];
    var chapters = [];
    raw.forEach(function (c) {
      if (locked(c)) return;
      var n = parseFloat(c.number);
      var name = "Chapter " + c.number + (c.title && String(c.title).trim() ? " - " + String(c.title).trim() : "");
      var ch = { name: name, url: SITE + "/series/" + slug + "/" + c.slug + "#" + c.id };
      if (!isNaN(n)) ch.number = n;
      if (c.createdAt) ch.date = c.createdAt;
      chapters.push({ ch: ch, n: isNaN(n) ? -1 : n, i: chapters.length });
    });
    chapters.sort(function (a, b) { return a.n - b.n || a.i - b.i; });

    var genres = [];
    var t = String(p.seriesType || "");
    if (t) genres.push(t.charAt(0) + t.substring(1).toLowerCase());
    (p.genres || []).forEach(function (g) { if (g.name && genres.indexOf(g.name) < 0) genres.push(g.name); });

    var summary = text(p.postContent);
    if (p.alternativeTitles) summary += (summary ? "\n\n" : "") + "Alternative names: " + p.alternativeTitles;
    if (genres.length) summary += (summary ? "\n\n" : "") + "Genres: " + genres.join(", ");

    return {
      name: p.postTitle,
      cover: p.featuredImage || null,
      author: [p.author, p.artist].filter(function (x, i, a) { return x && a.indexOf(x) === i; }).join(", "),
      summary: summary,
      status: STATUS[p.seriesStatus] || "Unknown",
      genres: genres,
      chapters: chapters.map(function (x) { return x.ch; })
    };
  },

  parseChapter: function (url) {
    var m = /#(\d+)$/.exec(String(url));
    var id;
    if (m) {
      id = m[1];
    } else {
      // A URL without the id fragment: find the chapter through the series list.
      var cm = /\/series\/([^\/?#]+)\/([^\/?#]+)/.exec(String(url));
      if (!cm) throw new Error("not a Vortex Scans chapter URL: " + url);
      var post = api("/api/post", { postSlug: cm[1] }).post;
      var cs = ((api("/api/chapters", { postId: post.id }).post || {}).chapters || []);
      for (var i = 0; i < cs.length; i++) if (cs[i].slug === cm[2]) id = cs[i].id;
      if (!id) throw new Error("Chapter not found: " + url);
    }
    var c = api("/api/chapter", { chapterId: id }).chapter;
    if (!c) throw new Error("Vortex Scans returned no chapter");
    if (c.isLockedByCoins || c.isPermanentlyLocked || c.isShortLinkLocked) throw new Error("This chapter is locked on Vortex Scans");
    var imgs = (c.images || []).slice().sort(function (a, b) {
      return (a.order == null ? 1e9 : a.order) - (b.order == null ? 1e9 : b.order);
    });
    if (!imgs.length) throw new Error("Vortex Scans returned no pages for this chapter");
    return { headers: { "User-Agent": "NovelForge" }, pages: imgs.map(function (x) { return String(x.url).replace(/ /g, "%20"); }) };
  }
};
