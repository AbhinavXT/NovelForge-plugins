// Standard Ebooks (standardebooks.org): carefully produced public-domain
// editions. The table of contents at <book>/text lists one page per chapter;
// each chapter page is clean XHTML.

var SITE = "https://standardebooks.org";

// Site address (mirror pattern): library ids and URLs stay on SITE; fetches use the address from
// settings and links read back from the mirror are mapped to SITE again.
function base() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
function host(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(SITE) === 0 ? b + u.slice(SITE.length) : u; }
function canon(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(b) === 0 ? SITE + u.slice(b.length) : u; }

var PER_PAGE = 24;
// Front and back matter that is not part of the story.
var SKIP = /\/text\/(titlepage|imprint|colophon|uncopyright|halftitlepage|endnotes|loi)$/;

function clean(s) { return String(s || "").replace(/\s+/g, " ").trim(); }

/** A results page, or [] past the last page (the site redirects those to the last page). */
function listBooks(query, sort, tag, page) {
  var url = SITE + "/ebooks?per-page=" + PER_PAGE + "&page=" + Math.max(1, page);
  if (sort) url += "&sort=" + sort;
  if (query) url += "&query=" + encodeURIComponent(query);
  if (tag) url += "&tags[]=" + encodeURIComponent(tag);
  var r = fetch(host(url));
  if (!r.ok) throw new Error("Standard Ebooks answered " + r.status);
  if (page > 1 && String(r.url).indexOf("page=" + page) < 0) return [];
  var doc = parseHtml(r.text(), r.url);
  var out = [];
  doc.select("li[typeof='schema:Book']").forEach(function (li) {
    var a = li.selectFirst("p a[href]");
    var name = li.selectFirst("span[property='schema:name']");
    if (!a || !name) return;
    var author = li.selectFirst("p.author span[property='schema:name']");
    var img = li.selectFirst("img");
    out.push({
      name: clean(name.text()),
      url: canon(a.absUrl("href")),
      author: author ? clean(author.text()) : null,
      cover: img ? canon(img.absUrl("src")) : null
    });
  });
  return out;
}

var TAGS = [["Adventure", "adventure"], ["Children's", "childrens"], ["Comedy", "comedy"], ["Drama", "drama"],
  ["Fantasy", "fantasy"], ["Fiction", "fiction"], ["Horror", "horror"], ["Mystery", "mystery"],
  ["Nonfiction", "nonfiction"], ["Poetry", "poetry"], ["Satire", "satire"], ["Science Fiction", "science-fiction"],
  ["Shorts", "shorts"], ["Travel", "travel"]];

function uniqueTrimmed(list) {
  var out = [];
  list.forEach(function (g) { g = clean(g); if (g && out.indexOf(g) < 0) out.push(g); });
  return out;
}

module.exports = {
  id: "standardebooks",
  name: "Standard Ebooks",
  version: "1.0.1",
  site: SITE,
  api: 2,
  lang: "en",
  rateLimitMs: 500,
  stripCredits: false,
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of Standard Ebooks if it moves to a new domain (default https://standardebooks.org). Your library is kept." }
  ],

  filters: {
    categories: [],
    orderBys: [
      { label: "Popularity", value: "popularity" },
      { label: "Newest", value: "default" },
      { label: "Author (A-Z)", value: "author-alpha" },
      { label: "Shortest first", value: "length" },
      { label: "Easiest to read", value: "reading-ease" }
    ],
    tags: TAGS.map(function (t) { return { label: t[0], value: t[1] }; })
  },

  browseNovels: function (page, f) {
    return listBooks("", (f && f.orderBy) || "popularity", f && f.tag, page);
  },

  popularNovels: function (page) {
    return listBooks("", "popularity", null, page);
  },

  searchNovels: function (query, page) {
    return listBooks(query, "relevance", null, page || 1);
  },

  parseNovel: function (url) {
    url = canon(String(url).replace(/\/text(\/.*)?$/, "").replace(/\/+$/, ""));
    var doc = parseHtml(fetchText(host(url)), host(url));
    var title = doc.selectFirst("h1[property='schema:name']") || doc.selectFirst("h1");
    var author = doc.selectFirst("a[property='schema:author'] span[property='schema:name']");
    var cover = url + "/downloads/cover.jpg";
    var summary = doc.select("#description p").map(function (p) { return clean(p.text()); })
      .filter(function (t) { return t && !/^Donat|^Support/i.test(t); }).join("\n\n");

    var toc = parseHtml(fetchText(host(url + "/text")), host(url + "/text"));
    var chapters = [];
    var seen = {};
    toc.select("a[href]").forEach(function (a) {
      var u = canon(a.absUrl("href")).replace(/#.*$/, "");
      if (u.indexOf(url + "/text/") !== 0 || seen[u] || SKIP.test(u)) return;
      seen[u] = true;
      var name = clean(a.text());
      if (!name) return;
      if (/^[IVXLCDM]+$|^\d+$/.test(name)) name = "Chapter " + name;
      chapters.push({ name: name, url: u, number: chapters.length + 1 });
    });
    return {
      name: title ? clean(title.text()) : url,
      cover: cover,
      author: author ? clean(author.text()) : null,
      summary: summary,
      status: "Completed",
      genres: uniqueTrimmed(doc.select("ul.tags a[href^=/subjects/]").map(function (a) { return a.text(); })),
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var doc = parseHtml(fetchText(host(url)), host(url));
    doc.select("header, nav, footer, [hidden], a[href*='endnotes#'], script, style").forEach(function (n) { n.remove(); });
    var body = doc.selectFirst("body") || doc;
    var out = [];
    body.select("h2, h3, h4, h5, h6, p, li").forEach(function (el) {
      // Lines of verse are separated by <br>.
      var html = el.html().replace(/<br\s*\/?>/gi, "\n");
      var t = clean(parseHtml("<p>" + html + "</p>").text()).trim();
      if (t) out.push(t);
    });
    if (out.length === 0) throw new Error("No text found");
    return paragraphsToHtml(out);
  }
};
