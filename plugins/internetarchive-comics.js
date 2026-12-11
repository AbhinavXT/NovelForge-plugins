// Internet Archive comics (https://archive.org), scanned comic books and graphic novels in the "Comic Books and
// Graphic Novels" collection, through the Archive's public JSON endpoints:
//   /advancedsearch.php  catalogue and search,
//   /metadata/{identifier}  title, creator, description, page count and file list,
//   https://iiif.archive.org/iiif/{identifier}${page}/...  page images (the same images the Archive's own
//   BookReader shows).
// Needs NovelForge plugin API 3 (manga sources).
//
// Rights: the Archive hosts uploads of mixed status. By default this plugin lists only items whose uploader
// marked them public domain / CC0 and never lists access-restricted (lending-only) items. The "Public domain
// only" setting can be switched off to browse the whole collection; those items are the Archive's to serve and
// the user's to judge. Nothing here is paywalled and no login is used.
//
// One item is one title. A short item is a single chapter; an item of more than 300 pages (compendiums, bound
// volumes) is split into 200-page parts so a chapter stays a sensible size. Items with no scanned pages (audio,
// video, raw PDFs) are not offered by the search because the query asks for the "texts" media type, and one that
// has no page count fails with a clear message.

var SITE = "https://archive.org";

// Site address (mirror pattern): library URLs stay on SITE; only fetches use the address from settings.
function base() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
function host(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(SITE) === 0 ? b + u.slice(SITE.length) : u; }
var UA = { "User-Agent": "NovelForge", "Accept": "application/json" };
var PAGE_SIZE = 24;
var PART = 200;       // pages per chapter when an item is split
var SPLIT_OVER = 300; // items up to this many pages stay one chapter
var IIIF = "https://iiif.archive.org/iiif/";

var SUBJECTS = [
  "Superhero", "Horror", "Science fiction", "Western", "Romance", "Humor", "Crime", "War", "Funny animals",
  "Fantasy", "Adventure", "Detective", "Jungle", "Manga", "Newspaper strips", "Underground comix"
];

function lucene(s) {
  return String(s).replace(/[\\+\-!(){}\[\]^"~*?:\/]|&&|\|\|/g, " ").replace(/\s+/g, " ").trim();
}

function ident(url) {
  var m = /archive\.org\/details\/([^\/?#]+)/i.exec(String(url));
  if (!m) throw new Error("not an Internet Archive item URL: " + url);
  return decodeURIComponent(m[1]);
}

function getJson(url) {
  var r = fetch(host(url), { headers: UA });
  if (r.status === 429 || r.status === 503) throw new Error("The Internet Archive is busy (HTTP " + r.status + "). Wait a minute and retry.");
  if (!r.ok) throw new Error("Internet Archive HTTP " + r.status + " for " + url);
  return r.json();
}

function stripHtml(s) {
  return String(s || "")
    .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li)>/gi, "\n").replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"").replace(/&#0?39;/g, "'")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function first(v) { return Array.isArray(v) ? v[0] : v; }

function list(page, query, sort) {
  var q = "collection:comics AND mediatype:texts AND -access-restricted-item:true";
  if (prefs.get("publicDomainOnly", true)) q += " AND (licenseurl:*publicdomain* OR licenseurl:*cc0*)";
  if (query) q += " AND (" + query + ")";
  var url = base() + "/advancedsearch.php?q=" + encodeURIComponent(q) +
    "&fl%5B%5D=identifier&fl%5B%5D=title&sort%5B%5D=" + encodeURIComponent(sort || "downloads desc") +
    "&rows=" + PAGE_SIZE + "&page=" + page + "&output=json";
  var docs = (getJson(url).response || {}).docs || [];
  return docs.map(function (d) {
    return { name: String(first(d.title) || d.identifier), url: SITE + "/details/" + d.identifier,
      cover: "https://archive.org/services/img/" + d.identifier };
  });
}

// Number of scanned pages: the item's imagecount, else the leaf count in its scandata file.
function pageCount(id, md) {
  var n = parseInt(first((md.metadata || {}).imagecount), 10);
  if (n > 0) return n;
  var files = md.files || [];
  for (var i = 0; i < files.length; i++) {
    if (files[i].format === "Scandata" || /_scandata\.xml$/.test(files[i].name)) {
      var r = fetch(base() + "/download/" + encodeURIComponent(id) + "/" + encodeURIComponent(files[i].name), { headers: { "User-Agent": "NovelForge" } });
      if (!r.ok) break;
      var m = /<leafCount>\s*(\d+)\s*</.exec(r.text());
      if (m) return parseInt(m[1], 10);
      break;
    }
  }
  return 0;
}

function uniqueTrimmed(list) {
  var out = [];
  list.forEach(function (g) { g = String(g == null ? "" : g).replace(/\s+/g, " ").trim(); if (g && out.indexOf(g) < 0) out.push(g); });
  return out;
}

module.exports = {
  id: "internetarchive-comics",
  name: "Internet Archive Comics",
  version: "1.0.1",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  rateLimitMs: 500,

  preferences: [
    { key: "publicDomainOnly", type: "switch", title: "Public domain only", default: true,
      summary: "List only items the uploader marked public domain or CC0. Turn off to browse the whole Comic Books and Graphic Novels collection, whose rights vary." },
    { key: "quality", type: "select", title: "Page quality", default: "1400",
      options: [{ label: "Standard (1400 px wide)", value: "1400" }, { label: "Small (900 px wide)", value: "900" },
        { label: "Original scan (largest)", value: "full" }] },
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of the Internet Archive if it moves to a new domain (default https://archive.org). Your library is kept; the image server is unchanged." }
  ],

  filters: {
    orderBys: [
      { label: "Most downloaded", value: "downloads desc" }, { label: "Newest upload", value: "publicdate desc" },
      { label: "Title", value: "titleSorter asc" }, { label: "Oldest first", value: "date asc" }
    ],
    tags: [{ label: "Any", value: "" }].concat(SUBJECTS.map(function (s) { return { label: s, value: s }; }))
  },

  browseNovels: function (page, f) {
    f = f || {};
    var q = f.tag ? "subject:(\"" + lucene(f.tag) + "\")" : "";
    return list(page, q, f.orderBy);
  },

  popularNovels: function (page) {
    return list(page, "", "downloads desc");
  },

  searchNovels: function (query, page) {
    var t = lucene(query);
    if (!t) return [];
    return list(page, "title:(" + t + ") OR creator:(" + t + ")", "downloads desc");
  },

  parseNovel: function (url) {
    var id = ident(url);
    var md = getJson(base() + "/metadata/" + encodeURIComponent(id));
    var m = md.metadata || {};
    if (!m.title) throw new Error("Internet Archive item not found: " + id);
    var n = pageCount(id, md);
    var chapters = [];
    var item = SITE + "/details/" + id;
    if (n > SPLIT_OVER) {
      var parts = Math.ceil(n / PART);
      for (var i = 0; i < parts; i++) {
        var from = i * PART + 1, to = Math.min(n, (i + 1) * PART);
        chapters.push({ name: "Part " + (i + 1) + " (pages " + from + "-" + to + ")", url: item + "?part=" + (i + 1), number: i + 1 });
      }
    } else {
      chapters.push({ name: "Read", url: item, number: 1 });
    }
    var author = Array.isArray(m.creator) ? m.creator.join(", ") : (m.creator || "");
    var summary = stripHtml(first(m.description));
    return {
      name: String(first(m.title)),
      cover: "https://archive.org/services/img/" + id,
      author: String(author),
      summary: summary,
      status: "Completed",
      genres: uniqueTrimmed([].concat(m.subject || []).join(";").split(/[;,]/)),
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var id = ident(url);
    var part = /[?&]part=(\d+)/.exec(String(url));
    var md = getJson(base() + "/metadata/" + encodeURIComponent(id));
    var n = pageCount(id, md);
    if (!n) throw new Error("This Internet Archive item has no scanned pages the app can read");
    var from = 0, to = n;
    if (part && n > SPLIT_OVER) {
      from = (parseInt(part[1], 10) - 1) * PART;
      to = Math.min(n, from + PART);
    }
    var q = String(prefs.get("quality", "1400"));
    var pages = [];
    for (var i = from; i < to && pages.length < 1000; i++) {
      pages.push(q === "full"
        ? SITE + "/download/" + encodeURIComponent(id) + "/page/n" + i + ".jpg"
        : IIIF + encodeURIComponent(id) + "%24" + i + "/full/" + q + ",/0/default.jpg");
    }
    if (!pages.length) throw new Error("This part has no pages");
    return { headers: { "User-Agent": "NovelForge" }, pages: pages };
  }
};
