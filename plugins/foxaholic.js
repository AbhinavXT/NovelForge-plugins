// Foxaholic — translated web novels on the Madara (WordPress "wp-manga") theme.
//
//   novel   fox_<slug>             https://www.foxaholic.com/novel/<slug>/
//   chapter fox_<slug>_<chapter>   https://www.foxaholic.com/novel/<slug>/<chapter>/
//
// Written from the Madara novel layout (see hiraethtranslation.js); foxaholic.com answered 403 to the
// build machine, so it is not verified against live pages. Paid or locked chapters have no text
// and are skipped when they carry the free-chap class.

var SITE = "https://www.foxaholic.com";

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
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.5"
};

function get(url, post) {
  try {
    var init = { headers: HEADERS };
    if (post) { init.method = "POST"; init.body = ""; }
    var r = fetch(host(url), init);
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
function pathParts(url) {
  return String(url).replace(/^https?:\/\/[^/]+/, "").split("?")[0].split("#")[0].split("/").filter(function (s) { return s; });
}
function novelSlug(url) {
  var p = pathParts(url);
  return p[0] === "novel" ? p[1] || "" : "";
}

function coverOf(img) {
  if (!img) return null;
  var keys = ["data-src", "data-lazy-src", "src"];
  for (var i = 0; i < keys.length; i++) {
    var v = img.attr(keys[i]);
    if (v && v.indexOf("data:") !== 0) return img.absUrl(keys[i]) || v;
  }
  return null;
}

function parseList(doc) {
  var out = [], seen = {};
  doc.select("div.c-tabs-item__content, div.page-item-detail").forEach(function (c) {
    var a = c.selectFirst(".post-title a, h3 a, h4 a, h5 a");
    if (!a) return;
    var href = canon(a.absUrl("href"));
    var slug = novelSlug(href);
    var name = a.text().trim();
    if (!slug || !name || seen[slug]) return;
    seen[slug] = true;
    out.push({ id: "fox_" + slug, name: name, url: SITE + "/novel/" + slug + "/", author: "Unknown", cover: coverOf(c.selectFirst("img")), summary: "" });
  });
  return out;
}

function chaptersFrom(doc, slug) {
  var chapters = [], seen = {};
  doc.select("li.wp-manga-chapter").forEach(function (li) {
    if (li.hasClass("premium") || li.hasClass("locked")) return;
    var a = li.selectFirst("a");
    if (!a) return;
    var url = canon(a.absUrl("href"));
    var parts = pathParts(url);
    var seg = parts[parts.length - 1];
    if (!url || !seg || seen[seg] || parts[1] !== slug) return;
    seen[seg] = true;
    chapters.push({ id: "fox_" + slug + "_" + seg, name: a.text().trim() || seg, url: url });
  });
  // The page lists newest first.
  chapters.reverse();
  chapters.forEach(function (c, i) { c.number = i + 1; });
  return chapters;
}

module.exports = {
  id: "foxaholic",
  name: "Foxaholic",
  version: "1.0.0",
  site: SITE,
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of Foxaholic if it moves to a new domain (default https://www.foxaholic.com). Your library is kept." }
  ],
  lang: "en",

  filters: {
    orderBys: [
      { label: "Latest Update", value: "latest" },
      { label: "Most Views", value: "views" },
      { label: "Trending", value: "trending" },
      { label: "Rating", value: "rating" },
      { label: "New", value: "new-manga" },
      { label: "A-Z", value: "alphabet" }
    ]
  },

  browseNovels: function (page, f) {
    var doc = get(SITE + "/page/" + page + "/?s&post_type=wp-manga&m_orderby=" + (f.orderBy || "latest"));
    return doc ? parseList(doc) : [];
  },

  popularNovels: function (page) {
    return module.exports.browseNovels(page, { category: null, orderBy: "views" });
  },

  searchNovels: function (query) {
    var doc = get(SITE + "/?s=" + encodeURIComponent(query) + "&post_type=wp-manga");
    return doc ? parseList(doc) : [];
  },

  parseNovel: function (url) {
    var doc = get(url);
    if (!doc) return null;
    var slug = novelSlug(url);
    var h1 = doc.selectFirst("div.post-title h1");
    if (!h1 || !slug) return null;
    // Badges ("HOT", "NEW") sit inside the heading as spans.
    h1.select("span").forEach(function (s) { s.remove(); });

    var chapters = chaptersFrom(doc, slug);
    if (!chapters.length) {
      var ajax = get(SITE + "/novel/" + slug + "/ajax/chapters/", true);
      if (ajax) chapters = chaptersFrom(ajax, slug);
    }

    var statusText = "";
    doc.select("div.post-content_item").forEach(function (item) {
      if (text(item.selectFirst(".summary-heading")).toLowerCase().indexOf("status") >= 0) statusText = text(item.selectFirst(".summary-content")).toLowerCase();
    });

    return {
      id: "fox_" + slug,
      name: h1.text().trim(),
      author: text(doc.selectFirst("div.author-content a")) || "Unknown",
      cover: coverOf(doc.selectFirst("div.summary_image img")),
      summary: text(doc.selectFirst("div.summary__content")),
      status: statusText.indexOf("complet") >= 0 ? "Completed" : statusText.indexOf("ongoing") >= 0 ? "Ongoing" : "Unknown",
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var doc = get(url);
    if (!doc) return null;
    var content = doc.selectFirst("div.reading-content div.text-left") || doc.selectFirst("div.text-left") || doc.selectFirst("div.reading-content");
    if (!content) return null;
    content.select("script, style, ins, iframe, noscript, .adsbygoogle, .code-block").forEach(function (n) { n.remove(); });
    var out = content.select("p").map(function (p) { return p.text().trim(); }).filter(function (s) { return s.length > 0; });
    if (!out.length) {
      out = content.html().split(/<br\s*\/?>/i).map(function (s) { return parseHtml(s).selectFirst("body").text().trim(); })
        .filter(function (s) { return s.length > 0; });
    }
    return out.length ? paragraphsToHtml(out) : null;
  }
};
