// Drake Scans (https://drakecomic.net), manhwa/manhua/webtoons. Needs NovelForge plugin API 3 (manga sources).
//
// The site is a Next.js app. The catalogue and search come from the site's own JSON endpoints
// (/api/series?sort=popular&page=N, /api/search?q=). A series page and a chapter page embed their data in the
// streamed "self.__next_f.push" chunks (series details, one page of 100 chapters via ?page=N, page image paths).
// Images are plain /uploads/... files and need no headers. Coin-locked chapters are left out of the chapter list;
// the novels the site also hosts are left out. Series flagged mature are hidden unless Include mature comics is on.

var SITE = "https://drakecomic.net";
var UA = { "User-Agent": "NovelForge" };
var PAGE_SIZE = 24;

function abs(p) { return /^https?:/i.test(p) ? p : SITE + p; }

function getJson(path) {
  var r = fetch(SITE + path, { headers: UA });
  if (!r.ok) throw new Error("Drake Scans HTTP " + r.status + " for " + path);
  return r.json();
}

// The decoded RSC payload of a page: all pushed string chunks joined.
function rsc(path) {
  var r = fetch(SITE + path, { headers: UA });
  if (!r.ok) throw new Error("Drake Scans HTTP " + r.status + " for " + path);
  var html = r.text(), out = "", m;
  var re = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g;
  while ((m = re.exec(html))) out += JSON.parse('"' + m[1] + '"');
  return out;
}

// The JSON value that follows `marker` in the payload (marker ends right before the value).
function valueAfter(s, marker, from) {
  var i = s.indexOf(marker, from || 0);
  if (i < 0) return null;
  i += marker.length;
  var open = s.charAt(i), close = open === "[" ? "]" : "}", depth = 0, inStr = false, j;
  for (j = i; j < s.length; j++) {
    var c = s.charAt(j);
    if (inStr) { if (c === "\\") j++; else if (c === '"') inStr = false; }
    else if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return JSON.parse(s.substring(i, j + 1));
  }
  return null;
}

function item(s) { return { name: s.title, url: SITE + "/series/comic/" + s.slug, cover: abs(s.coverImage) }; }

function visible(s) {
  return s.type !== "WEB_NOVEL" && (prefs.get("mature", false) || !(s.isMature || s.nsfw));
}

function slugOf(url) {
  var m = /\/series\/(?:comic\/)?([^\/?#]+)/.exec(String(url));
  if (!m || m[1] === "comic") throw new Error("not a Drake Scans series URL: " + url);
  return m[1];
}

var STATUS = { ONGOING: "Ongoing", COMPLETED: "Completed", HIATUS: "Hiatus", DROPPED: "Dropped", CANCELLED: "Dropped" };

module.exports = {
  id: "drakescans",
  name: "Drake Scans",
  version: "1.0.0",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  nsfw: true,
  rateLimitMs: 400,

  preferences: [
    { key: "mature", type: "switch", title: "Include mature comics", default: false,
      summary: "Show series the site flags as mature. Off by default." }
  ],

  popularNovels: function (page) {
    // An empty list ends paging in the app, so when the mature filter empties a page, read up to 3 more.
    for (var p = page; p <= page + 3; p++) {
      var d = getJson("/api/series?sort=popular&limit=" + PAGE_SIZE + "&page=" + p);
      if (!d || !d.data) throw new Error("Drake Scans: unexpected catalogue response; the site may have changed");
      var out = d.data.filter(visible).map(item);
      if (out.length || !d.data.length) return out;
    }
    return [];
  },

  // The search endpoint returns one page of best matches only.
  searchNovels: function (query, page) {
    var q = String(query || "").trim();
    if (page > 1 || q.length < 2) return [];
    var d = getJson("/api/search?q=" + encodeURIComponent(q));
    if (!d || !d.series) throw new Error("Drake Scans: unexpected search response; the site may have changed");
    return d.series.filter(visible).map(item);
  },

  parseNovel: function (url) {
    var slug = slugOf(url), path = "/series/comic/" + slug;
    var s = rsc(path);
    var at = s.indexOf('"chapters":[{"id"');
    var series = at < 0 ? null : valueAfter(s.substring(0, at), '"series":', s.lastIndexOf('"series":{', at));
    if (!series) throw new Error("Drake Scans: series data not found; the site layout may have changed");
    var pages = parseInt((/"totalPages":(\d+)/.exec(s.substring(at)) || [0, "1"])[1], 10) || 1;

    var list = [], p = 1;
    for (;;) {
      var chunk = p === 1 ? s : rsc(path + "?page=" + p);
      var cs = valueAfter(chunk, '"chapters":', chunk.indexOf('"chapters":[{"id"'));
      if (!cs) throw new Error("Drake Scans: chapter list not found; the site layout may have changed");
      list = list.concat(cs);
      if (++p > pages) break;
    }
    var chapters = list.filter(function (c) { return !c.isLocked || c.hasAccess; }).map(function (c) {
      var name = c.title && /\D/.test(String(c.title)) ? String(c.title) : "Chapter " + c.number;
      return { name: name, url: SITE + path + "/chapter/" + c.number, number: c.number };
    });

    return {
      name: series.title,
      cover: abs(series.coverImage),
      author: "",
      summary: series.description || "",
      status: STATUS[series.status] || "Unknown",
      genres: (series.genres || []).map(function (g) { return g.name; }).filter(function (g) { return g; }),
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var m = /\/series\/(?:comic\/)?([^\/?#]+)\/chapter\/([^\/?#]+)/.exec(String(url));
    if (!m) throw new Error("not a Drake Scans chapter URL: " + url);
    var s = rsc("/series/comic/" + m[1] + "/chapter/" + m[2]);
    var pages = valueAfter(s, '"pages":', s.indexOf('"pages":[{'));
    if (!pages || !pages.length) throw new Error("Drake Scans returned no pages for this chapter");
    var out = pages.filter(function (p) { return p.kind === "CONTENT" || !p.kind; });
    if (out.some(function (p) { return p.isRedacted || !p.imageUrl; })) throw new Error("This Drake Scans chapter is locked (coins)");
    return { headers: UA, pages: out.map(function (p) { return abs(p.imageUrl); }) };
  }
};
