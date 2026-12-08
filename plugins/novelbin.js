// NovelBin — web novel aggregator on the NovelFull engine (same layout as ReadNovelFull).
//
//   novel   nbin_<slug>             https://novelbin.com/b/<slug>
//   chapter nbin_<slug>_<chapter>   https://novelbin.com/b/<slug>/<chapter>
//
// Written from the NovelFull template (see readnovelfull.js) and NovelBin's known URLs; novelbin.com
// answered 503 to the build machine, so it is not verified against live pages.

var SITE = "https://novelbin.com";

// Site address (mirror pattern): library ids and URLs stay on SITE; fetches use the address from
// settings and links read back from the mirror are mapped to SITE again.
function base() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
function host(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(SITE) === 0 ? b + u.slice(SITE.length) : u; }
function canon(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(b) === 0 ? SITE + u.slice(b.length) : u; }

var HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.5"
};

function get(url) {
  try {
    var r = fetch(host(url), { headers: HEADERS });
    if (!r.ok) {
      console.error("Request failed: " + r.status + " " + url);
      return null;
    }
    return parseHtml(r.text(), host(url));
  } catch (e) {
    console.error("fetch error: " + e.message);
    return null;
  }
}

function text(n) { return n ? n.text().trim() : ""; }

/** https://novelbin.com/b/some-novel[/chapter] -> some-novel */
function novelSlug(url) {
  var m = /\/b\/([^/?#]+)/.exec(String(url));
  return m ? m[1] : "";
}
function lastSegment(url) {
  var s = String(url).split("?")[0].split("#")[0].replace(/\/+$/, "");
  return s.substring(s.lastIndexOf("/") + 1);
}

function parseList(doc) {
  var out = [], seen = {};
  doc.select("div.list-novel div.row").forEach(function (row) {
    var a = row.selectFirst("h3.novel-title > a");
    if (!a) return;
    var href = canon(a.absUrl("href"));
    var slug = novelSlug(href);
    var title = a.text().trim();
    if (!slug || !title || seen[slug]) return;
    seen[slug] = true;
    var img = row.selectFirst("img");
    var cover = img ? (img.attr("data-src") || img.attr("src") || "") : "";
    cover = cover.split("novel_200_89").join("novel");
    out.push({ id: "nbin_" + slug, name: title, url: SITE + "/b/" + slug, author: text(row.selectFirst(".author")) || "Unknown",
      cover: cover || null, summary: "" });
  });
  return out;
}

function infoMeta(doc, label) {
  var items = doc.select("ul.info-meta > li");
  for (var i = 0; i < items.length; i++) {
    var h3 = items[i].selectFirst("h3");
    if (h3 && h3.text().toLowerCase().indexOf(label) >= 0) return items[i];
  }
  return null;
}

function chaptersFrom(links, slug) {
  var chapters = [], seen = {};
  links.forEach(function (link) {
    var url = canon(link.absUrl("href")) || "";
    var seg = lastSegment(url);
    if (!url || !seg || seen[seg]) return;
    seen[seg] = true;
    var span = link.selectFirst("span");
    var title = (span ? span.text() : link.text()).trim() || link.attr("title") || seg;
    chapters.push({ id: "nbin_" + slug + "_" + seg, number: chapters.length + 1, name: title, url: url });
  });
  return chapters;
}

var WATERMARKS = ["novelbin.com", "novelbin.me", "NovelBin.net", "novelbin.net"];

module.exports = {
  id: "novelbin",
  name: "NovelBin",
  version: "1.0.0",
  site: SITE,
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of NovelBin if it moves to a new domain (default https://novelbin.com). Your library is kept." }
  ],
  lang: "en",

  filters: {
    orderBys: [
      { label: "Hot Novels", value: "top-hot-novel" },
      { label: "Most Popular", value: "top-view-novel" },
      { label: "Latest Release", value: "latest" },
      { label: "Completed", value: "completed" }
    ]
  },

  browseNovels: function (page, f) {
    var doc = get(SITE + "/sort/" + (f.orderBy || "top-hot-novel") + "?page=" + page);
    return doc ? parseList(doc) : [];
  },

  popularNovels: function (page) {
    return module.exports.browseNovels(page, { category: null, orderBy: null, tag: null });
  },

  searchNovels: function (query) {
    var doc = get(SITE + "/search?keyword=" + encodeURIComponent(query));
    return doc ? parseList(doc) : [];
  },

  parseNovel: function (url) {
    var doc = get(url);
    if (!doc) return null;
    var slug = novelSlug(url);
    var title = text(doc.selectFirst("h3.title"));
    if (!title || !slug) return null;

    var rating = doc.selectFirst("[data-novel-id]");
    var novelId = (rating && rating.attr("data-novel-id")) || slug;

    var authorMeta = infoMeta(doc, "author");
    var statusMeta = infoMeta(doc, "status");
    var statusText = text(statusMeta).toLowerCase();
    var cover = doc.selectFirst(".book img");

    var archive = get(SITE + "/ajax/chapter-archive?novelId=" + encodeURIComponent(novelId));
    var chapters = archive ? chaptersFrom(archive.select("ul.list-chapter li a"), slug) : [];
    if (!chapters.length) chapters = chaptersFrom(doc.select("ul.list-chapter li a"), slug);

    return {
      id: "nbin_" + slug,
      name: title,
      author: (authorMeta && text(authorMeta.selectFirst("a"))) || "Unknown",
      cover: cover ? (cover.attr("data-src") || cover.absUrl("src")) : null,
      summary: text(doc.selectFirst("div.desc-text")),
      status: statusText.indexOf("completed") >= 0 ? "Completed" : statusText.indexOf("ongoing") >= 0 ? "Ongoing" : "Unknown",
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var doc = get(url);
    if (!doc) return null;
    var content = doc.selectFirst("#chr-content") || doc.selectFirst("#chapter-content") || doc.selectFirst(".chr-c");
    if (!content) return null;
    content.select("script, style, ins, iframe, noscript, .ads, .adsbygoogle, [id^=pf-], .unlock-buttons").forEach(function (n) { n.remove(); });
    var out = content.select("p").map(function (p) { return p.text().trim(); });
    out = out.filter(function (s) {
      if (s.length === 0) return false;
      for (var i = 0; i < WATERMARKS.length; i++) if (s.toLowerCase() === WATERMARKS[i].toLowerCase()) return false;
      return true;
    });
    if (!out.length) {
      out = content.html().split(/<br\s*\/?>/i).map(function (s) { return parseHtml(s).selectFirst("body").text().trim(); })
        .filter(function (s) { return s.length > 0; });
    }
    return out.length ? paragraphsToHtml(out) : null;
  }
};
