// Project Gutenberg (gutenberg.org): public-domain books.
//
// A book is one HTML file, so chapters are cut from it at its headings
// (h2, else h3, else h1). The chapter url is the book file plus "#n<index>";
// parseChapter fetches the file again and returns the same slice. Books that
// have no HTML edition fall back to the plain-text file as a single chapter.

var SITE = "https://www.gutenberg.org";

// Site address (mirror pattern): library ids and URLs stay on SITE; fetches use the address from
// settings and links read back from the mirror are mapped to SITE again.
function base() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
function host(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(SITE) === 0 ? b + u.slice(SITE.length) : u; }
function canon(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(b) === 0 ? SITE + u.slice(b.length) : u; }

var HEADERS = { "Accept-Language": "en-US,en;q=0.7" };
var PAGE_SIZE = 25;

function get(url) {
  return fetchHtml(host(url), { headers: HEADERS });
}

function clean(s) { return String(s || "").replace(/\s+/g, " ").trim(); }

function bookId(url) {
  var m = /\/ebooks\/(\d+)/.exec(url) || /\/epub\/(\d+)\//.exec(url);
  return m ? m[1] : "";
}

function listBooks(url) {
  var doc = get(url);
  var out = [];
  doc.select("li.booklink").forEach(function (li) {
    var a = li.selectFirst("a.link");
    if (!a) return;
    var id = bookId(a.attr("href") || "");
    var title = li.selectFirst(".title");
    if (!id || !title) return;
    var sub = li.selectFirst(".subtitle");
    var img = li.selectFirst("img.cover-thumb");
    out.push({
      name: clean(title.text()),
      url: SITE + "/ebooks/" + id,
      author: sub ? clean(sub.text()) : null,
      cover: img && img.attr("src") ? canon(img.absUrl("src")) : SITE + "/cache/epub/" + id + "/pg" + id + ".cover.medium.jpg"
    });
  });
  return out;
}

function listUrl(page, query, order) {
  var q = "?start_index=" + ((Math.max(1, page) - 1) * PAGE_SIZE + 1);
  if (query) q += "&query=" + encodeURIComponent(query);
  q += "&sort_order=" + (order || (query ? "downloads" : "downloads"));
  return SITE + "/ebooks/search/" + q;
}

function htmlUrl(id) { return SITE + "/cache/epub/" + id + "/pg" + id + "-images.html"; }
function txtUrl(id) { return SITE + "/cache/epub/" + id + "/pg" + id + ".txt"; }

/** Parsed book body with boilerplate and page numbers removed, or null when there is no HTML edition. */
function loadBook(id) {
  var r = fetch(host(htmlUrl(id)), { headers: HEADERS });
  if (!r.ok) return null;
  var doc = parseHtml(r.text(), host(htmlUrl(id)));
  doc.select(".pg-boilerplate, #pg-header, #pg-footer, .pagenum, script, style, table.toc, .toc, h1 .caption, h2 .caption, h3 .caption").forEach(function (n) { n.remove(); });
  keepDropCaps(doc);
  return doc;
}

/**
 * Drop caps are often an <img alt="H"> (sometimes inside span.letra / .dropcap) followed by the rest of the
 * word as text; Jsoup's text() ignores images, so "HAPPY" would read "APPY". Turn such an image into its
 * alt letter. Only a single-letter alt sitting directly before text is touched, so figures are unaffected.
 */
function keepDropCaps(doc) {
  doc.select("p img[alt], div img[alt]").forEach(function (img) {
    var alt = clean(img.attr("alt"));
    if (!/^[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]$/.test(alt)) return;
    var holder = img.parent();
    var tag = holder ? holder.tagName().toLowerCase() : "";
    var cls = holder ? (holder.attr("class") || "") : "";
    var inCap = tag === "span" && (/letra|drop|cap|initial|first/i.test(cls) || clean(holder.text()) === "");
    var direct = tag === "p" && img.prev() === null;
    if (!inCap && !direct) return;
    var span = parseHtml("<span>" + alt.replace(/&/g, "&amp;").replace(/</g, "&lt;") + "</span>", "https://www.gutenberg.org/").selectFirst("span");
    if (span) img.replaceWith(span);
  });
  // Drop caps written as text in a styled span ("<span class=dropcap>H</span>APPY") already read correctly.
}

/** Splits the book at headings: [{ name, paras: [text] }]. */
function splitBook(doc) {
  var levels = ["h2", "h3", "h1"];
  var tag = null;
  for (var i = 0; i < levels.length; i++) {
    var n = doc.select(levels[i]).length;
    if (n >= 2 && n <= 600) { tag = levels[i]; break; }
  }
  var parts = [];
  var cur = null;
  doc.select("h1, h2, h3, h4, p, pre").forEach(function (el) {
    var name = el.tagName().toLowerCase();
    var t = clean(el.text());
    if (name === tag) {
      cur = { name: t || ("Part " + (parts.length + 1)), paras: [] };
      parts.push(cur);
      return;
    }
    if (!t) return;
    if (!cur) {
      if (tag) return; // front matter before the first heading
      cur = { name: "Text", paras: [] };
      parts.push(cur);
    }
    cur.paras.push(name === "pre" ? el.wholeText().trim() : t);
  });
  if (!tag && parts.length === 0) return [];
  // Drop empty entries (tables of contents, title pages) but keep order.
  return parts.filter(function (p) { return p.paras.length > 0; });
}

function textBook(id) {
  var raw = fetchText(host(txtUrl(id)), { headers: HEADERS }).replace(/\r/g, "");
  var s = raw.search(/\*\*\* ?START OF (THE|THIS) PROJECT GUTENBERG[^\n]*\*\*\*/);
  if (s >= 0) raw = raw.slice(raw.indexOf("\n", s) + 1);
  var e = raw.search(/\*\*\* ?END OF (THE|THIS) PROJECT GUTENBERG/);
  if (e >= 0) raw = raw.slice(0, e);
  return raw.split(/\n\s*\n/).map(function (p) { return clean(p); }).filter(function (p) { return p; });
}

var LANGS = [
  ["English", "en"], ["French", "fr"], ["German", "de"], ["Spanish", "es"], ["Italian", "it"],
  ["Portuguese", "pt"], ["Dutch", "nl"], ["Finnish", "fi"], ["Chinese", "zh"], ["Latin", "la"],
  ["Greek", "el"], ["Swedish", "sv"], ["Danish", "da"], ["Esperanto", "eo"], ["Hungarian", "hu"]
];

module.exports = {
  id: "gutenberg",
  name: "Project Gutenberg",
  version: "1.0.1",
  site: SITE,
  api: 2,
  lang: "en",
  rateLimitMs: 500,
  stripCredits: false,
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of Project Gutenberg if it moves or you prefer a mirror (default https://www.gutenberg.org). Your library is kept." }
  ],

  filters: {
    categories: [{ label: "All languages", value: "" }].concat(LANGS.map(function (l) { return { label: l[0], value: l[1] }; })),
    orderBys: [
      { label: "Most downloaded", value: "downloads" },
      { label: "Newest", value: "release_date" },
      { label: "Title", value: "title" },
      { label: "Author", value: "authors" }
    ],
    tags: []
  },

  browseNovels: function (page, f) {
    var q = f && f.category ? "l." + f.category : "";
    return listBooks(listUrl(page, q, f && f.orderBy));
  },

  popularNovels: function (page) {
    return listBooks(listUrl(page, "", "downloads"));
  },

  searchNovels: function (query, page) {
    return listBooks(listUrl(page || 1, query, "downloads"));
  },

  parseNovel: function (url) {
    var id = bookId(url);
    var doc = get(SITE + "/ebooks/" + id);
    var title = doc.selectFirst("td[itemprop=headline]") || doc.selectFirst("#book_title");
    var author = doc.selectFirst("a[itemprop=creator]");
    var cover = doc.selectFirst("img.cover-art");
    var summary = "";
    var status = "Completed";
    doc.select("table.bibrec tr").forEach(function (tr) {
      var th = tr.selectFirst("th");
      var td = tr.selectFirst("td");
      if (!th || !td) return;
      if (/^summary$/i.test(clean(th.text()))) summary = clean(td.text()).replace(/\s*\(This is an automatically generated summary\.\)\s*$/i, "");
    });
    var subjects = doc.select("td[property='dcterms:subject'] a").map(function (a) { return clean(a.text()); }).filter(function (s) { return s; });
    if (!summary && subjects.length) summary = "Subjects: " + subjects.join("; ");

    var chapters = [];
    var book = loadBook(id);
    var parts = book ? splitBook(book) : [];
    if (parts.length > 0) {
      parts.forEach(function (p, i) {
        chapters.push({ name: p.name, url: htmlUrl(id) + "#n" + i, number: i + 1 });
      });
    } else {
      chapters.push({ name: clean(title ? title.text() : "Full text"), url: txtUrl(id), number: 1 });
    }
    return {
      name: clean(title ? title.text() : "Book " + id),
      cover: cover ? canon(cover.absUrl("src")) : SITE + "/cache/epub/" + id + "/pg" + id + ".cover.medium.jpg",
      author: author ? clean(author.text()).replace(/^([^,]+),\s*([^,\d]+?)(,.*)?$/, "$2 $1") : null,
      summary: summary,
      status: status,
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var id = bookId(url);
    if (/\.txt($|#)/.test(url)) return paragraphsToHtml(textBook(id));
    var m = /#n(\d+)$/.exec(url);
    var index = m ? parseInt(m[1], 10) : 0;
    var book = loadBook(id);
    if (!book) return paragraphsToHtml(textBook(id));
    var parts = splitBook(book);
    var part = parts[index];
    if (!part) throw new Error("Chapter not found in book " + id);
    return paragraphsToHtml(part.paras);
  }
};
