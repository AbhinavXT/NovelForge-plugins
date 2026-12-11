// GoodNovel: free chapters only. Most books open with a few free chapters and put the
// rest behind coins or an app subscription. The catalog pages mark paid chapters with a
// lock; those are left out of the chapter list, and a locked chapter that is opened
// anyway fails instead of showing its preview.
//
//   browse   GET /stories/<Genre>-novels?page=N
//   search   GET /search/<query>
//   details  GET /book/<Title>_<bookId>
//   chapters GET /book_catalog/<bookId>/<page>   (10 per page, in order)
//   text     GET /book/<Title>_<bookId>/Chapter-N_<chapterId>

var SITE = "https://www.goodnovel.com";
var MAX_CATALOG_PAGES = 60;

// Site address (mirror pattern): library ids and URLs stay on SITE; fetches use the address from
// settings and links read back from the mirror are mapped to SITE again.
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

function page(url) {
  return fetchText(host(url), { headers: HEADERS });
}

function bookPath(url) {
  var m = /\/book\/([^\/?#]+)/.exec(String(url));
  return m ? m[1] : null;
}

/** The embedded state lists every book on the page with its real cover; the <img> tags only hold a placeholder. */
function coverMap(html) {
  var map = {};
  var parts = html.split('"bookName":"');
  for (var i = 1; i < parts.length; i++) {
    var seg = parts[i].substring(0, 1500);
    var ne = seg.indexOf('","');
    var pe = seg.indexOf('"pseudonym":"');
    var ce = seg.indexOf('"cover":"');
    if (ne < 0 || ce < 0) continue;
    var cstart = ce + 9;
    var cend = seg.indexOf('"', cstart);
    if (cend < 0) continue;
    var author = null;
    if (pe >= 0) { var as = pe + 13; var ae = seg.indexOf('"', as); if (ae > as) author = seg.substring(as, ae).trim(); }
    try {
      map[JSON.parse('"' + seg.substring(0, ne) + '"')] = { author: author, cover: JSON.parse('"' + seg.substring(cstart, cend) + '"') };
    } catch (e) { /* skip */ }
  }
  return map;
}

function listFrom(html) {
  var doc = parseHtml(html, SITE);
  var covers = coverMap(html);
  var seen = {}, out = [];
  doc.select("a[href^=/book/]").forEach(function (a) {
    var path = bookPath(a.attr("href"));
    if (!path || path.indexOf("/") >= 0 || seen[path]) return;
    var t = a.selectFirst("h2, h3");
    var name = t ? t.text().trim() : "";
    if (!name) {
      var par = a.parent();
      if (par && /^h[23]$/i.test(par.tagName())) name = a.text().trim();
    }
    if (!name) return;
    seen[path] = true;
    var extra = covers[name] || {};
    out.push({ name: name, url: SITE + "/book/" + path, cover: extra.cover || null, author: extra.author || null });
  });
  return out;
}

function summaryOf(doc) {
  var el = doc.selectFirst("p#bidph");
  return el ? el.text().trim() : null;
}

function readable(html) {
  var plainText = String(html)
    .replace(/<\/?p[^>]*>|<br\s*\/?>/gi, "\n");
  var lines = parseHtml("<div>" + plainText + "</div>").wholeText().split("\n");
  var out = [];
  lines.forEach(function (l) {
    var t = l.replace(/\s+/g, " ").trim();
    if (t) out.push(t);
  });
  return out;
}

function uniqueTrimmed(list) {
  var out = [];
  list.forEach(function (g) { g = String(g == null ? "" : g).replace(/\s+/g, " ").trim(); if (g && out.indexOf(g) < 0) out.push(g); });
  return out;
}

module.exports = {
  id: "goodnovel",
  name: "GoodNovel",
  version: "1.0.1",
  site: SITE,
  api: 2,
  lang: "en",
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of GoodNovel if it moves to a new domain (default https://www.goodnovel.com). Your library is kept." }
  ],
  rateLimitMs: 400,

  filters: {
    categories: [
      { label: "Fantasy", value: "Fantasy-novels" },
      { label: "Romance", value: "Romance-novels" },
      { label: "Werewolf", value: "Werewolf-novels" },
      { label: "Fated Mate", value: "Fated-mate-novels" },
      { label: "Billionaire", value: "Billionaire-novels" },
      { label: "Mafia", value: "Mafia-novels" },
      { label: "Paranormal", value: "Paranormal-novels" },
      { label: "Campus", value: "Campus-novels" },
      { label: "Apocalypse", value: "Apocalypse-novels" },
      { label: "Eastern", value: "Eastern-novels" }
    ],
    orderBys: [],
    tags: []
  },

  browseNovels: function (p, f) {
    var cat = (f && f.category) || "Fantasy-novels";
    return listFrom(page(SITE + "/stories/" + cat + (p > 1 ? "?page=" + p : "")));
  },

  popularNovels: function (p) {
    return module.exports.browseNovels(p, {});
  },

  searchNovels: function (query, p) {
    if (p > 1) return [];
    return listFrom(page(SITE + "/search/" + encodeURIComponent(String(query).trim())));
  },

  parseNovel: function (url) {
    var path = bookPath(url);
    if (!path) throw new Error("Not a GoodNovel book link: " + url);
    var idm = /_(\d+)$/.exec(path);
    if (!idm) throw new Error("Book id not found in " + url);
    var html = page(SITE + "/book/" + path);
    var doc = parseHtml(html, host(SITE + "/book/" + path));

    var h1 = doc.selectFirst("h1");
    var name = h1 ? h1.text().trim() : null;
    if (!name) throw new Error("Novel not found: " + path);
    var cm = doc.selectFirst("meta[itemprop=image]") || doc.selectFirst("meta[property=og:image]");
    var cover = cm ? cm.attr("content") : null;
    var am = /written by (.+?) that covers/.exec(html);
    var status = doc.selectFirst("strong.book_status");

    var chapters = [];
    var done = false;
    for (var n = 1; n <= MAX_CATALOG_PAGES && !done; n++) {
      var cdoc = parseHtml(page(SITE + "/book_catalog/" + idm[1] + "/" + n), SITE);
      var boxes = cdoc.select(".catalog-box");
      if (boxes.length === 0) break;
      boxes.forEach(function (box) {
        var a = box.selectFirst("a[href^=/book/]");
        if (!a) return;
        // Paid chapters carry a plain lock (free ones show a download icon); chapters are paid from some point on, so stop there.
        if (box.selectFirst(".cat-lock:not(.download)")) { done = true; return; }
        if (done) return;
        var t = box.selectFirst("h2");
        chapters.push({
          name: (t ? t.text().trim() : a.attr("title")) || ("Chapter " + (chapters.length + 1)),
          url: SITE + a.attr("href"),
          number: chapters.length + 1
        });
      });
    }

    return {
      name: name, cover: cover, author: am ? am[1].trim() : null, summary: summaryOf(doc),
      status: status ? status.text().trim() : null,
      genres: uniqueTrimmed(doc.select("a[href^=/tag/]").map(function (a) { return a.text(); })),
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var doc = parseHtml(page(url), host(url));
    if (doc.selectFirst(".read-unclock")) throw new Error("This chapter is locked (GoodNovel free chapters only).");
    var body = doc.selectFirst(".read-content");
    if (!body) throw new Error("Chapter text not found.");
    var out = readable(body.html());
    if (out.length === 0) throw new Error("Chapter is empty.");
    return paragraphsToHtml(out);
  }
};
