// Wikisource (English): a library of public-domain texts, read through the
// MediaWiki API. A work is a page; when it has subpages ("Title/Chapter 1")
// each subpage linked from it is a chapter, otherwise the page itself is the
// single chapter. Chapter structure varies from work to work.

var SITE = "https://en.wikisource.org";

// Site address (mirror pattern): library ids and URLs stay on SITE; fetches use the address from
// settings and links read back from the mirror are mapped to SITE again.
function base() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
function host(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(SITE) === 0 ? b + u.slice(SITE.length) : u; }
function canon(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(b) === 0 ? SITE + u.slice(b.length) : u; }

// Wikimedia asks API clients to identify themselves.
var HEADERS = { "User-Agent": "NovelForge (Android reader; plugin wikisource)", "Accept": "application/json" };
var PAGE_SIZE = 30;

function clean(s) { return String(s || "").replace(/\s+/g, " ").trim(); }

function api(params) {
  params.format = "json";
  params.formatversion = "2";
  return JSON.parse(fetchText(host(SITE + "/w/api.php?" + encodeForm(params)), { headers: HEADERS }));
}

function titleOf(url) {
  var m = /\/wiki\/([^?#]+)/.exec(String(url));
  var t = m ? m[1] : String(url);
  try { t = decodeURIComponent(t); } catch (e) { }
  return t.replace(/_/g, " ");
}

function urlOf(title) {
  return SITE + "/wiki/" + encodeURIComponent(String(title).replace(/ /g, "_")).replace(/%2F/g, "/").replace(/%3A/g, ":").replace(/%2C/g, ",");
}

function items(titles) {
  return titles.filter(function (t) { return t.title.indexOf("/") < 0 && t.title.indexOf(":") < 0; })
    .map(function (t) { return { name: t.title, url: urlOf(t.title), summary: t.summary || null }; });
}

function category(cat, page) {
  var cont = null;
  var members = [];
  for (var i = 1; i <= Math.max(1, page); i++) {
    var p = { action: "query", list: "categorymembers", cmtitle: "Category:" + cat, cmnamespace: "0", cmtype: "page", cmlimit: String(PAGE_SIZE) };
    if (cont) p.cmcontinue = cont;
    var r = api(p);
    members = (r.query && r.query.categorymembers) || [];
    cont = r.continue && r.continue.cmcontinue;
    if (!cont && i < page) return [];
  }
  return items(members);
}

function parsePage(title) {
  var r = api({ action: "parse", page: title, prop: "text", redirects: "1", disableeditsection: "1", disabletoc: "1" });
  if (!r.parse) throw new Error("Page not found: " + title);
  return { title: r.parse.title, doc: parseHtml(r.parse.text, SITE) };
}

var CATEGORIES = [["Novels", "Novels"], ["Short stories", "Short stories"], ["Poems", "Poems"], ["Plays", "Plays"], ["Fairy tales", "Fairy tales"]];

module.exports = {
  id: "wikisource",
  name: "Wikisource",
  version: "1.0.0",
  site: SITE,
  api: 2,
  lang: "en",
  rateLimitMs: 1000,
  stripCredits: false,
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of the Wikisource edition (default https://en.wikisource.org, English). Your library is kept." }
  ],

  filters: {
    categories: CATEGORIES.map(function (c) { return { label: c[0], value: c[1] }; }),
    orderBys: [],
    tags: []
  },

  browseNovels: function (page, f) {
    return category((f && f.category) || "Novels", page);
  },

  popularNovels: function (page) {
    return category("Novels", page);
  },

  searchNovels: function (query, page) {
    var r = api({ action: "query", list: "search", srsearch: query, srnamespace: "0", srlimit: "20", srwhat: "title", sroffset: String(((page || 1) - 1) * 20) });
    var hits = ((r.query && r.query.search) || []).map(function (s) {
      return { title: s.title, summary: clean(String(s.snippet || "").replace(/<[^>]+>/g, "")) };
    });
    if (hits.length === 0 && (page || 1) === 1) {
      // Title search found nothing: fall back to full text.
      r = api({ action: "query", list: "search", srsearch: query, srnamespace: "0", srlimit: "20" });
      hits = ((r.query && r.query.search) || []).map(function (s) {
        return { title: s.title, summary: clean(String(s.snippet || "").replace(/<[^>]+>/g, "")) };
      });
    }
    // Disambiguation and "Versions of" pages are not readable works.
    return items(hits.filter(function (h) { return !/may refer to|Works entitled|Versions of|Editions of|disambiguation/i.test(h.summary); }));
  },

  parseNovel: function (url) {
    var p = parsePage(titleOf(url));
    var doc = p.doc;
    var prefix = "/wiki/" + p.title.replace(/ /g, "_") + "/";
    var chapters = [];
    var seen = {};
    doc.select("a[href]").forEach(function (a) {
      var href = a.attr("href") || "";
      if (a.hasClass("new") || href.indexOf("redlink=1") >= 0) return;
      var dec = href;
      try { dec = decodeURIComponent(href); } catch (e) { }
      dec = dec.replace(/#.*$/, "");
      if (dec.indexOf(prefix) !== 0 || dec.length === prefix.length || seen[dec]) return;
      seen[dec] = true;
      var name = clean(a.text());
      if (!name) return;
      chapters.push({ name: name, url: SITE + href.replace(/#.*$/, ""), number: chapters.length + 1 });
    });
    if (chapters.length === 0) chapters.push({ name: p.title, url: urlOf(p.title), number: 1 });

    var author = doc.selectFirst(".wst-header .contributor-text a, #header_author_text a, .fn a");
    var notes = doc.selectFirst(".wst-header-notes, #header_notes");
    return {
      name: p.title,
      cover: null,
      author: author ? clean(author.text()) : null,
      summary: notes ? clean(notes.text()) : "",
      status: "Completed",
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var p = parsePage(titleOf(url));
    var doc = p.doc;
    doc.select(".ws-noexport, .noprint, style, script, .mw-editsection, .pagenum, sup.reference, .reference, .mw-references-wrap, ol.references, table, .navbox, .toc, #toc").forEach(function (n) { n.remove(); });
    var out = [];
    doc.select("h2, h3, h4, h5, h6, p, dd, li").forEach(function (el) {
      if ((el.tagName().toLowerCase() === "dd" || el.tagName().toLowerCase() === "li") && el.selectFirst("p, dd, li")) return;
      var t = clean(el.text());
      if (t) out.push(t);
    });
    if (out.length === 0) throw new Error("No text found on " + p.title);
    return paragraphsToHtml(out);
  }
};
