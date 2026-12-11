// Genesis Studio: translated web novels. Only the free chapters are listed: the novel
// page states how many are free ("freeThrough"); later chapters are drip-locked or need
// a pass and are left out. A locked chapter that is opened anyway fails, because the
// site serves only a preview for it and says so in the page's structured data.
//
//   catalog  GET /            (trending / new releases cards), GET /novels (A to Z list)
//   details  GET /novels/<slug>   (JSON-LD Book, chapter links, embedded JSON)
//   chapter  GET /novels/<slug>/chapter-<n>   (.chapter-content-html)

var SITE = "https://genesistudio.com";
var PAGE_SIZE = 20;

// Site address (mirror pattern): library ids and URLs stay on SITE; fetches use the address from
// settings and links read back from the mirror are mapped to SITE again.
function base() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
function host(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(SITE) === 0 ? b + u.slice(SITE.length) : u; }

var HEADERS = {
  "User-Agent": "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
  "Accept-Language": "en-US,en;q=0.5"
};

function slugOf(url) {
  var m = /\/novels\/([^\/?#]+)/.exec(String(url));
  return m ? m[1] : null;
}

function imageOf(img) {
  if (!img) return null;
  var set = img.attr("srcset") || img.attr("src") || "";
  var first = set.split(",")[0].trim().split(" ")[0].replace(/#.*$/, "");
  return /^https?:/.test(first) ? first.replace(/&amp;/g, "&") : null;
}

function cardsFrom(doc) {
  var seen = {}, out = [];
  doc.select("a[href^=/novels/]").forEach(function (a) {
    var slug = slugOf(a.attr("href"));
    if (!slug || slug === "" || seen[slug] || /^(genre|tag|search)$/.test(slug)) return;
    var img = a.selectFirst("img");
    var name = (img && img.attr("alt")) || a.text().trim();
    if (!name) return;
    seen[slug] = true;
    out.push({ name: name.trim(), url: SITE + "/novels/" + slug, cover: imageOf(img) });
  });
  return out;
}

function azList() {
  var doc = fetchHtml(host(SITE + "/novels"), { headers: HEADERS });
  var out = [];
  doc.select("nav[aria-label*='A to Z'] a[href^=/novels/]").forEach(function (a) {
    var slug = slugOf(a.attr("href"));
    var name = a.text().trim();
    if (slug && name) out.push({ name: name, url: SITE + "/novels/" + slug });
  });
  return out;
}

function uniqueTrimmed(list) {
  var out = [];
  list.forEach(function (g) { g = String(g == null ? "" : g).replace(/\s+/g, " ").trim(); if (g && out.indexOf(g) < 0) out.push(g); });
  return out;
}

module.exports = {
  id: "genesisstudio",
  name: "Genesis Studio",
  version: "1.0.1",
  site: SITE,
  api: 2,
  lang: "en",
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of Genesis Studio if it moves to a new domain (default https://genesistudio.com). Your library is kept." }
  ],
  rateLimitMs: 400,

  popularNovels: function (page) {
    if (page <= 1) return cardsFrom(fetchHtml(host(SITE + "/"), { headers: HEADERS }));
    return azList().slice((page - 2) * PAGE_SIZE, (page - 1) * PAGE_SIZE);
  },

  searchNovels: function (query, page) {
    if (page > 1) return [];
    var q = String(query).toLowerCase().trim();
    return azList().filter(function (n) { return n.name.toLowerCase().indexOf(q) >= 0; }).slice(0, 40);
  },

  parseNovel: function (url) {
    var slug = slugOf(url);
    if (!slug) throw new Error("Not a Genesis Studio novel link: " + url);
    var html = fetchText(host(SITE + "/novels/" + slug), { headers: HEADERS });
    var doc = parseHtml(html, host(SITE + "/novels/" + slug));

    var name = null, author = null, summary = null, genres = [];
    doc.select("script[type=application/ld+json]").forEach(function (s) {
      try {
        var j = JSON.parse(s.html());
        (Array.isArray(j) ? j : [j]).forEach(function (o) {
          if (o && o["@type"] === "Book" && !name) {
            name = o.name; summary = o.description || null;
            author = o.author && o.author.name ? o.author.name : null;
            genres = [].concat(o.genre || []);
          }
        });
      } catch (e) { /* not JSON */ }
    });
    var h1 = doc.selectFirst("h1");
    if (!name && h1) name = h1.text().trim();
    if (!name) throw new Error("Novel not found: " + slug);
    var meta = doc.selectFirst("meta[name=description]");
    if (!summary && meta) summary = meta.attr("content");

    var cover = null;
    doc.select("img").forEach(function (img) {
      if (!cover && img.attr("alt") === name) cover = imageOf(img);
    });

    var status = /serialization\\+"\s*:\s*\\+"([A-Za-z ]+)/.exec(html);
    var free = /freeThrough\\+"\s*:\s*(\d+)/.exec(html);
    var freeThrough = free ? parseInt(free[1], 10) : null;

    var chapters = [];
    doc.select("nav[aria-label^=Chapters] a[href*=/chapter-]").forEach(function (a) {
      var m = /\/chapter-(\d+)/.exec(a.attr("href"));
      if (!m) return;
      var n = parseInt(m[1], 10);
      if (freeThrough !== null && n > freeThrough) return;   // locked
      var title = a.text().trim();
      chapters.push({ name: title || ("Chapter " + n), url: SITE + "/novels/" + slug + "/chapter-" + n, number: n });
    });

    return {
      name: name, cover: cover, author: author, summary: summary,
      status: status ? status[1] : null, genres: uniqueTrimmed(genres), chapters: chapters
    };
  },

  parseChapter: function (url) {
    var html = fetchText(host(url), { headers: HEADERS });
    if (/"isAccessibleForFree"\s*:\s*false/.test(html)) throw new Error("This chapter is locked (Genesis Studio free chapters only).");
    var doc = parseHtml(html, host(url));
    var body = doc.selectFirst(".chapter-content-html");
    if (!body) throw new Error("Chapter text not found.");
    var out = [];
    body.select("p").forEach(function (p) {
      // Skip a paragraph that only wraps other paragraphs; they are read on their own.
      if (p.select("p").length > 1) return;
      var t = p.text().trim();
      if (t) out.push(t);
    });
    if (out.length === 0) throw new Error("Chapter is empty.");
    return paragraphsToHtml(out);
  }
};
