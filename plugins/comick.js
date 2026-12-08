// Comick (https://comick.dev), via its public JSON API (https://api.comick.dev).
// Needs NovelForge plugin API 3 (manga sources).
//
// Comick is an index: chapters are uploaded by scanlation groups, and the same chapter often exists
// several times. One entry per chapter number is listed (the first the API returns), in the language
// chosen in settings. The API host (and the site's domain) has moved several times, so the API address
// is a setting; novel and chapter URLs stay on SITE, so the library is unaffected.
//
// Endpoints: /v1.0/search (list, search), /comic/{slug}/ (details), /comic/{hid}/chapters (chapters),
// /chapter/{hid}/get_images, else /chapter/{hid} (pages). Images come from the CDN named in each page entry
// (default https://meo.comick.pictures); no Referer is needed. Adult titles (erotica, pornographic) are
// hidden unless "Show adult titles" is on. The details and chapter endpoints sit behind Cloudflare, which
// the app's hidden-WebView solver clears; the search and list endpoints are open.

var SITE = "https://comick.dev";
var API = "https://api.comick.dev";
var CDN = "https://meo.comick.pictures";

function apiBase() {
  var d = String(prefs.get("domain", API) || "").trim().replace(/\/+$/, "");
  if (!d) return API;
  if (!/^https?:\/\//i.test(d)) d = "https://" + d;
  return d;
}
var PER_PAGE = 30;
var UA = { "User-Agent": "NovelForge", "Accept": "application/json" };
var STATUS = { 1: "Ongoing", 2: "Completed", 3: "Dropped", 4: "Hiatus" };

function api(path, params) {
  var q = [];
  Object.keys(params || {}).forEach(function (k) {
    var v = params[k];
    if (v == null || v === "") return;
    q.push(encodeURIComponent(k) + "=" + encodeURIComponent(v));
  });
  var r = fetch(apiBase() + path + (q.length ? "?" + q.join("&") : ""), { headers: UA });
  if (r.status === 429) throw new Error("Comick is rate limiting this connection (HTTP 429). Wait a minute and retry.");
  if (!r.ok) throw new Error("Comick HTTP " + r.status + " for " + path);
  return r.json();
}

function adultOk() { return prefs.get("adult", false) === true; }
function lang() { return String(prefs.get("lang", "en") || "en"); }

function coverOf(c) {
  if (c.cover_url) return c.cover_url;
  var m = c.md_covers && c.md_covers[0];
  return m && m.b2key ? CDN + "/" + m.b2key : null;
}

function item(c) { return { name: c.title, url: SITE + "/comic/" + c.slug, cover: coverOf(c) }; }

function list(page, params) {
  params.type = "comic";
  params.page = page;
  params.limit = PER_PAGE;
  params.tachiyomi = "true";
  var d = api("/v1.0/search", params);
  if (!Array.isArray(d)) return [];
  return d.filter(function (c) {
    return adultOk() || (c.content_rating !== "erotica" && c.content_rating !== "pornographic");
  }).map(item);
}

function slugOf(url) {
  var m = /\/comic\/([^\/?#]+)/.exec(String(url));
  if (!m) throw new Error("not a Comick series URL: " + url);
  return m[1];
}

function text(s) {
  return parseHtml("<div>" + String(s || "").replace(/\n/g, "<br>") + "</div>").text().trim();
}

function names(list) {
  var out = [];
  (list || []).forEach(function (a) { var n = a && (a.name || a); if (typeof n === "string" && n && out.indexOf(n) < 0) out.push(n); });
  return out;
}

module.exports = {
  id: "comick",
  name: "Comick",
  version: "1.0.0",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  preferences: [
    { key: "domain", type: "text", title: "API address", default: API,
      summary: "Address of the Comick data server (default https://api.comick.dev). Change it if Comick moves to a new domain; your library is kept. The cover and page image servers are unchanged." },
    { key: "lang", type: "select", title: "Chapter language", default: "en",
      options: [
        { label: "English", value: "en" }, { label: "Spanish", value: "es" }, { label: "Spanish (Latin America)", value: "es-la" },
        { label: "French", value: "fr" }, { label: "Portuguese (Brazil)", value: "pt-br" }, { label: "Indonesian", value: "id" },
        { label: "Russian", value: "ru" }, { label: "Italian", value: "it" }, { label: "German", value: "de" },
        { label: "Turkish", value: "tr" }, { label: "Vietnamese", value: "vi" }, { label: "Polish", value: "pl" }
      ] },
    { key: "adult", type: "switch", title: "Show adult titles", default: false,
      summary: "Include titles Comick rates erotica or pornographic in lists and search." }
  ],
  rateLimitMs: 500,

  filters: {
    categories: [
      { label: "Any origin", value: "" }, { label: "Manhwa (Korea)", value: "kr" },
      { label: "Manga (Japan)", value: "jp" }, { label: "Manhua (China)", value: "cn" }
    ],
    orderBys: [
      { label: "Most viewed", value: "view" }, { label: "Most followed", value: "follow" },
      { label: "Top rated", value: "rating" }, { label: "Latest update", value: "uploaded" },
      { label: "Newest", value: "created_at" }
    ],
    tags: [
      { label: "Any status", value: "" }, { label: "Ongoing", value: "1" },
      { label: "Completed", value: "2" }, { label: "Dropped", value: "3" }, { label: "Hiatus", value: "4" }
    ]
  },

  browseNovels: function (page, f) {
    f = f || {};
    return list(page, { sort: f.orderBy || "view", country: f.category || "", status: f.tag || "" });
  },

  popularNovels: function (page) {
    return list(page, { sort: "view" });
  },

  searchNovels: function (query, page) {
    return list(page, { q: String(query || "").trim() });
  },

  parseNovel: function (url) {
    var slug = slugOf(url);
    var d = api("/comic/" + encodeURIComponent(slug) + "/");
    var c = d.comic || d;
    if (!c || !c.hid) throw new Error("Comick returned no series for " + slug);

    var lg = lang();
    var seen = {}, raw = [];
    for (var page = 1; page <= 20; page++) {
      var cs = api("/comic/" + encodeURIComponent(c.hid) + "/chapters", { lang: lg, page: page, limit: 300 });
      var rows = cs.chapters || [];
      raw = raw.concat(rows);
      if (!rows.length || raw.length >= (cs.total || 0)) break;
    }
    var chapters = [];
    raw.forEach(function (ch) {
      if (!ch.hid) return;
      var key = (ch.vol ? "v" + ch.vol + ":" : "") + (ch.chap == null ? "t:" + (ch.title || ch.hid) : ch.chap);
      if (seen[key]) return;
      seen[key] = true;
      var n = parseFloat(ch.chap);
      var name = ch.chap == null || ch.chap === "" ? (ch.title || "Oneshot") :
        "Chapter " + ch.chap + (ch.title && String(ch.title).trim() ? " - " + String(ch.title).trim() : "");
      if (ch.vol) name = "Vol. " + ch.vol + " " + name;
      var o = { name: name, url: SITE + "/comic/" + slug + "/" + ch.hid + "-chapter-" + (ch.chap == null ? "0" : ch.chap) + "-" + lg };
      if (!isNaN(n)) o.number = n;
      if (ch.created_at) o.date = ch.created_at;
      chapters.push({ ch: o, n: isNaN(n) ? -1 : n, i: chapters.length });
    });
    chapters.sort(function (a, b) { return a.n - b.n || a.i - b.i; });

    var genres = [];
    (c.md_comic_md_genres || []).forEach(function (g) {
      var n = g && g.md_genres && g.md_genres.name;
      if (n && genres.indexOf(n) < 0) genres.push(n);
    });
    var summary = text(c.desc);
    var alt = names(c.md_titles).filter(function (t) { return t !== c.title; });
    if (alt.length) summary += (summary ? "\n\n" : "") + "Alternative names: " + alt.slice(0, 8).join(" | ");
    if (genres.length) summary += (summary ? "\n\n" : "") + "Genres: " + genres.join(", ");

    return {
      name: c.title,
      cover: coverOf(c),
      author: names((d.authors || []).concat(d.artists || [])).join(", "),
      summary: summary,
      status: STATUS[c.status] || "Unknown",
      genres: genres,
      chapters: chapters.map(function (x) { return x.ch; })
    };
  },

  parseChapter: function (url) {
    var m = /\/([^\/?#]+?)-chapter-[^\/?#]*$/.exec(String(url));
    if (!m) throw new Error("not a Comick chapter URL: " + url);
    var hid = m[1];
    var pages = [];
    // The pages endpoint has changed shape over time: a bare array from get_images, or an object holding
    // images / md_images (also under "chapter") from /chapter/{hid}. Try both, accept any known shape.
    var paths = ["/chapter/" + encodeURIComponent(hid) + "/get_images", "/chapter/" + encodeURIComponent(hid)];
    for (var i = 0; i < paths.length && !pages.length; i++) {
      var d;
      try { d = api(paths[i], { tachiyomi: "true" }); } catch (e) { if (i === paths.length - 1) throw e; continue; }
      var imgs = Array.isArray(d) ? d : [];
      if (!Array.isArray(d) && d) {
        var c = d.chapter || d;
        imgs = c.images || c.md_images || d.images || d.md_images || d.pages || [];
      }
      if (!Array.isArray(imgs)) imgs = [];
      imgs.forEach(function (x) {
        var u = typeof x === "string" ? x : x && (x.url || (x.b2key ? CDN + "/" + x.b2key : null));
        if (u) pages.push(String(u).replace(/ /g, "%20"));
      });
    }
    if (!pages.length) throw new Error("Comick returned no pages for this chapter");
    return { headers: { "User-Agent": "NovelForge" }, pages: pages };
  }
};
