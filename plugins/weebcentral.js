// Weeb Central (https://weebcentral.com), manga/manhwa/manhua aggregator, scraped from its HTMX HTML
// fragments: /search/data (catalogue cards), /series/{id} (details), /series/{id}/full-chapter-list
// (all chapters, newest first) and /chapters/{id}/images (page images).
// Needs NovelForge plugin API 3 (manga sources).
//
// Notes: page images (hot.planeptune.us) load without a Referer. Nothing on the site is paywalled.
// Chapters are listed oldest first.

var SITE = "https://weebcentral.com";

// Site address (mirror pattern): URLs kept in the library stay canonical (SITE); only fetches use the
// address from settings, and links read back from a mirror are mapped to SITE again.
function base() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
function host(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(SITE) === 0 ? b + u.slice(SITE.length) : u; }
function canon(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(b) === 0 ? SITE + u.slice(b.length) : u; }
var PAGE_SIZE = 32;
var UA = { "User-Agent": "NovelForge" };

var STATUS = { "Ongoing": "Ongoing", "Complete": "Completed", "Hiatus": "Hiatus", "Canceled": "Dropped", "Cancelled": "Dropped" };

function list(page, f) {
  f = f || {};
  var q = {
    text: f.text || "", sort: f.sort || "Popularity", order: f.sort === "Alphabet" ? "Ascending" : "Descending",
    official: "Any", display_mode: "Full Display", limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE
  };
  var url = host(SITE + "/search/data?" + encodeForm(q));
  if (f.type) url += "&included_type=" + encodeURIComponent(f.type);
  if (f.tag) url += "&included_tag=" + encodeURIComponent(f.tag);
  var doc = fetchHtml(url, { headers: UA });
  var out = [];
  doc.select("article.bg-base-300").forEach(function (a) {
    var link = a.selectFirst("a[href*=/series/]");
    if (!link) return;
    var img = a.selectFirst("img");
    var name = img && img.attr("alt") ? String(img.attr("alt")).replace(/ cover$/, "") : link.text();
    out.push({ name: name, url: canon(link.absUrl("href")), cover: img ? img.absUrl("src") : null });
  });
  return out;
}

// Value of a "<li><strong>Label</strong> ...</li>" row on the series page.
function row(doc, label) {
  var rows = doc.select("li");
  for (var i = 0; i < rows.length; i++) {
    var s = rows[i].selectFirst("strong");
    if (s && s.text().replace(/[:\s]+$/, "") === label) return rows[i];
  }
  return null;
}

function links(li) {
  return li ? li.select("a").map(function (a) { return a.text().trim(); }).filter(function (t) { return t; }) : [];
}

function uniqueTrimmed(list) {
  var out = [];
  list.forEach(function (g) { g = String(g == null ? "" : g).replace(/\s+/g, " ").trim(); if (g && out.indexOf(g) < 0) out.push(g); });
  return out;
}

module.exports = {
  id: "weebcentral",
  name: "Weeb Central",
  version: "1.2.0",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of Weeb Central if it moves to a new domain (default https://weebcentral.com). Your library is kept; image servers are unchanged." }
  ],
  rateLimitMs: 500,

  filters: {
    categories: [
      { label: "Any type", value: "" }, { label: "Manga", value: "Manga" }, { label: "Manhwa", value: "Manhwa" },
      { label: "Manhua", value: "Manhua" }, { label: "OEL", value: "OEL" }
    ],
    orderBys: [
      { label: "Popularity", value: "Popularity" }, { label: "Latest updates", value: "Latest Updates" },
      { label: "Recently added", value: "Recently Added" }, { label: "Subscribers", value: "Subscribers" },
      { label: "Alphabetical", value: "Alphabet" }
    ],
    tags: [{ label: "Any", value: "" }].concat([
      "Action", "Adult", "Adventure", "Comedy", "Doujinshi", "Drama", "Ecchi", "Fantasy", "Gender Bender",
      "Harem", "Hentai", "Historical", "Horror", "Isekai", "Josei", "Lolicon", "Martial Arts", "Mature",
      "Mecha", "Mystery", "Psychological", "Romance", "School Life", "Sci-fi", "Seinen", "Shotacon",
      "Shoujo", "Shoujo Ai", "Shounen", "Shounen Ai", "Slice of Life", "Smut", "Sports", "Supernatural",
      "Tragedy", "Yaoi", "Yuri"
    ].map(function (t) { return { label: t, value: t }; }))
  },

  browseNovels: function (page, f) {
    f = f || {};
    return list(page, { sort: f.orderBy, type: f.category, tag: f.tag });
  },

  popularNovels: function (page) {
    return list(page, { sort: "Popularity" });
  },

  searchNovels: function (query, page) {
    return list(page, { text: query, sort: "Best Match" });
  },

  parseNovel: function (url) {
    var doc = fetchHtml(host(url), { headers: UA });
    var h1 = doc.selectFirst("h1");
    var cover = doc.selectFirst("meta[property=og:image]");
    var desc = row(doc, "Description");
    var p = desc ? desc.selectFirst("p") : null;
    var status = links(row(doc, "Status"))[0] || "";

    // The series page only shows the latest chapters; this fragment has all of them, newest first.
    var m = /\/series\/([0-9A-Za-z]+)/.exec(String(url));
    if (!m) throw new Error("not a Weeb Central series URL: " + url);
    var cl = fetchHtml(host(SITE + "/series/" + m[1] + "/full-chapter-list"), { headers: UA });
    var chapters = [];
    cl.select("a[href*=/chapters/]").forEach(function (a) {
      var span = a.selectFirst("span.grow > span");
      var name = (span ? span.text() : a.text()).trim();
      var ch = { name: name, url: canon(a.absUrl("href")) };
      var n = /(?:Chapter|Ch\.?)\s*(\d+(?:\.\d+)?)/i.exec(name);
      if (n) ch.number = parseFloat(n[1]);
      chapters.push(ch);
    });
    chapters.reverse();

    return {
      name: h1 ? h1.text().trim() : "",
      cover: cover ? cover.attr("content") : null,
      author: links(row(doc, "Author(s)")).join(", "),
      summary: p ? p.text().trim() : "",
      status: STATUS[status] || "Unknown",
      genres: uniqueTrimmed(links(row(doc, "Tags(s)"))),
      chapters: chapters
    };
  },

  // "Related Series" (sequels, side stories) first, then the page's "Recommendations" carousel.
  relatedNovels: function (url) {
    var doc = fetchHtml(host(url), { headers: UA });
    var out = [], seen = {};
    function add(name, a, img) {
      var u = canon(a.absUrl("href"));
      var id = /\/series\/([0-9A-Za-z]+)/.exec(u); // the same series can appear with and without its slug
      if (!id || !name || seen[id[1]]) return;
      seen[id[1]] = true;
      out.push({ name: name, url: u, cover: img ? img.absUrl("src") : null });
    }
    var related = row(doc, "Related Series(s)");
    if (related) related.select("a[href*=/series/]").forEach(function (a) { add(a.text().trim(), a, null); });
    doc.select("li.glide__slide a[href*=/series/]").forEach(function (a) {
      var img = a.selectFirst("img");
      add(img && img.attr("alt") ? String(img.attr("alt")).replace(/ cover$/, "") : a.text().trim(), a, img);
    });
    return out;
  },

  parseChapter: function (url) {
    var m = /\/chapters\/([0-9A-Za-z]+)/.exec(String(url));
    if (!m) throw new Error("not a Weeb Central chapter URL: " + url);
    var doc = fetchHtml(host(SITE + "/chapters/" + m[1] + "/images?is_prev=False&current_page=1&reading_style=long_strip"), { headers: UA });
    var pages = [];
    doc.select("img[src]").forEach(function (i) {
      var s = i.absUrl("src");
      if (s && s.indexOf("/static/") < 0) pages.push(s);
    });
    if (!pages.length) throw new Error("Weeb Central returned no pages for this chapter");
    return { headers: { "User-Agent": "NovelForge" }, pages: pages };
  }
};
