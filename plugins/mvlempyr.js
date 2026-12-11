// MVLeMPyr — web novel aggregator (mostly machine-translated Chinese and Korean novels).
//
//   novel   mvl_<slug>          https://www.mvlempyr.io/novel/<slug>
//   chapter mvl_<slug>_<n>      https://www.mvlempyr.io/chapter/<novel-code>-<n>
//
// The catalogue comes from the site's WordPress REST API on chap.heliosarchive.online
// (one record per novel: novel-code, total-chapters, synopsis, status...). That API cannot
// sort by popularity or search text, and the chapter list is not published, so:
//   - lists are Newest, Recently updated or A-Z;
//   - search is a binary search over the pages sorted by slug, so it finds titles that start
//     with the query (case-insensitive, "the" included) plus whatever else sits on the two
//     pages around that point; it does not find a word in the middle of a title;
//   - chapters are numbered 1..total-chapters; titles are read when a chapter is opened.

var SITE = "https://www.mvlempyr.io";
var API = "https://chap.heliosarchive.online/wp-json/wp/v2/mvl-novels";
var PER_PAGE = 100;

// Site address (mirror pattern): library ids and URLs stay on SITE; fetches use the address from
// settings and links read back from the mirror are mapped to SITE again. (The catalogue API host
// is separate and is not affected.)
function base() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
function host(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(SITE) === 0 ? b + u.slice(SITE.length) : u; }

var HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.5"
};

function request(url) {
  try {
    var r = fetch(host(url), { headers: HEADERS });
    if (!r.ok) {
      console.error("Request failed: " + r.status + " " + url);
      return null;
    }
    return r;
  } catch (e) {
    console.error("fetch error: " + e.message);
    return null;
  }
}

function getJson(url) {
  var r = request(url);
  if (!r) return null;
  try { return r.json(); } catch (e) { return null; }
}

function getHtml(url) {
  var r = request(url);
  return r ? parseHtml(r.text(), host(url)) : null;
}

function coverOf(code) { return "https://assets.mvlempyr.app/images/300/" + code + ".webp"; }

function toNovel(n) {
  return {
    id: "mvl_" + n.slug,
    name: n.name,
    url: SITE + "/novel/" + n.slug,
    author: n["author-name"] || "Unknown",
    cover: coverOf(n["novel-code"]),
    summary: ""
  };
}

function listPage(page, order, orderby) {
  var data = getJson(API + "?per_page=" + PER_PAGE + "&page=" + page + "&orderby=" + orderby + "&order=" + order);
  return Array.isArray(data) ? data : null;
}

/** Plain paragraphs from the synopsis HTML (<br><br> separated). */
function synopsisText(html) {
  var body = parseHtml(String(html || "").replace(/<br\s*\/?>/gi, "\n")).selectFirst("body");
  return body ? body.text().replace(/[ \t]*\n[ \t]*/g, "\n").replace(/\n{2,}/g, "\n\n").trim() : "";
}

function uniqueTrimmed(list) {
  var out = [];
  list.forEach(function (g) { g = String(g == null ? "" : g).replace(/\s+/g, " ").trim(); if (g && out.indexOf(g) < 0) out.push(g); });
  return out;
}

module.exports = {
  id: "mvlempyr",
  name: "MVLeMPyr",
  version: "1.0.1",
  site: SITE,
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of MVLeMPyr if it moves to a new domain (default https://www.mvlempyr.io). Your library is kept." }
  ],
  lang: "en",

  filters: {
    orderBys: [
      { label: "Newest", value: "date:desc" },
      { label: "Recently Updated", value: "modified:desc" },
      { label: "A-Z", value: "slug:asc" }
    ]
  },

  browseNovels: function (page, f) {
    var parts = String(f.orderBy || "date:desc").split(":");
    var data = listPage(page, parts[1] || "desc", parts[0] || "date");
    return data ? data.map(toNovel) : [];
  },

  popularNovels: function (page) {
    return module.exports.browseNovels(page, { category: null, orderBy: null, tag: null });
  },

  searchNovels: function (query) {
    var q = String(query).trim().toLowerCase();
    var qs = q.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    if (!qs) return [];
    // Last page whose first slug sorts at or before the query.
    var lo = 1, hi = 160, found = 1;
    var cache = {};
    function first(p) {
      if (!(p in cache)) cache[p] = listPage(p, "asc", "slug");
      return cache[p];
    }
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      var items = first(mid);
      if (!items || !items.length) { hi = mid - 1; continue; } // past the last page
      if (items[0].slug <= qs) { found = mid; lo = mid + 1; } else { hi = mid - 1; }
    }
    var out = [], seen = {};
    [found, found + 1].forEach(function (p) {
      (first(p) || []).forEach(function (n) {
        if ((n.name.toLowerCase().indexOf(q) < 0 && n.slug.indexOf(qs) < 0) || seen[n.slug]) return;
        seen[n.slug] = true;
        out.push(toNovel(n));
      });
    });
    return out;
  },

  parseNovel: function (url) {
    var m = /\/novel\/([^/?#]+)/.exec(String(url));
    if (!m) return null;
    var slug = m[1];
    var data = getJson(API + "?slug=" + encodeURIComponent(slug));
    if (!Array.isArray(data) || !data.length) return null;
    var n = data[0];

    var chapters = [];
    var total = n["total-chapters"] || 0;
    for (var i = 1; i <= total; i++) {
      chapters.push({ id: "mvl_" + slug + "_" + i, number: i, name: "Chapter " + i, url: SITE + "/chapter/" + n["novel-code"] + "-" + i });
    }
    var status = String(n.status || "").toLowerCase();
    return {
      id: "mvl_" + slug,
      name: n.name,
      author: n["author-name"] || "Unknown",
      cover: coverOf(n["novel-code"]),
      summary: synopsisText(n.synopsis) || n["synopsis-text"] || "",
      status: status.indexOf("complete") >= 0 ? "Completed" : status.indexOf("ongoing") >= 0 ? "Ongoing"
        : status.indexOf("hiatus") >= 0 ? "Hiatus" : "Unknown",
      genres: uniqueTrimmed([].concat(n.genre || [], n.tags || [])),
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var doc = getHtml(url);
    if (!doc) return null;
    var content = doc.selectFirst("#chapter");
    if (!content) return null;
    content.select("script, style, ins, iframe, .adsbygoogle").forEach(function (x) { x.remove(); });
    var out = content.select("p").map(function (p) { return p.text().trim(); }).filter(function (s) { return s.length > 0; });
    if (!out.length) {
      out = content.html().split(/<br\s*\/?>/i).map(function (s) { return parseHtml(s).selectFirst("body").text().trim(); })
        .filter(function (s) { return s.length > 0; });
    }
    return out.length ? paragraphsToHtml(out) : null;
  }
};
