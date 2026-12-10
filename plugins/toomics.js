// Toomics English (https://global.toomics.com/en). Needs NovelForge plugin API 3 (manga sources).
//
// Official Korean webtoon service, adult-heavy: list it as NSFW in the repository index.
// Lists come from the public "ongoing" and home pages; a series page carries the whole episode list.
// Only episodes a signed-out visitor can open are offered: rows labelled FREE. Locked, VIP-only and
// coin episodes are skipped, never unlocked. Pages come from the public reader (img[data-src]); the
// image links are signed and expire, which the app handles by calling parseChapter again.
//
// Limits: the site's search is an Elasticsearch call with credentials issued per visit, which this
// plugin does not use; searchNovels filters the titles on the public listing pages instead, so it
// only finds those. Mature series may ask for age confirmation on the site; such an episode fails
// with a clear message.

var SITE = "https://global.toomics.com";
var BASE = SITE + "/en";

function siteBase() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
function host(url) { var b = siteBase(), u = String(url); return b !== SITE && u.indexOf(SITE) === 0 ? b + u.slice(SITE.length) : u; }
function canon(url) { var b = siteBase(), u = String(url); return b !== SITE && u.indexOf(b) === 0 ? SITE + u.slice(b.length) : u; }
function headers() { return { "Referer": siteBase() + "/" }; }
// Series and listing pages are fetched without a Referer: sent from the site itself, a series URL
// redirects straight to episode 1 instead of showing the episode list.
function html(url) { return fetchHtml(host(url)); }
function readerHtml(url) { return fetchHtml(host(url), { headers: headers() }); }

var CATEGORIES = [
  { label: "All ongoing", value: "ongoing_all" },
  { label: "Home", value: "home" },
  { label: "Monday", value: "ongoing/dow/1" },
  { label: "Tuesday", value: "ongoing/dow/2" },
  { label: "Wednesday", value: "ongoing/dow/3" },
  { label: "Thursday", value: "ongoing/dow/4" },
  { label: "Friday", value: "ongoing/dow/5" },
  { label: "Saturday", value: "ongoing/dow/6" },
  { label: "Sunday", value: "ongoing/dow/7" }
];

function thumb(img) {
  if (!img) return null;
  var u = img.attr("data-original") || img.attr("src") || "";
  return /^https?:/i.test(u) ? u.replace(/\?v=.*$/, "") : null;
}

// Listing pages: <a onclick="SectionClick.clickToon('/en/webtoon/episode/toon/ID', ...)"> with h4.title and img[data-original].
function cards(doc) {
  var out = [], seen = {};
  doc.select("a").forEach(function (a) {
    var oc = a.attr("onclick") || "";
    var m = /\/webtoon\/episode\/toon\/(\d+)/.exec(oc) || /\/webtoon\/episode\/toon\/(\d+)/.exec(a.attr("href") || "");
    if (!m || seen[m[1]]) return;
    var t = a.selectFirst(".title, h4, strong");
    var img = a.selectFirst("img");
    var name = t ? t.text().trim() : "";
    if (!name) return;
    seen[m[1]] = true;
    out.push({ name: name, url: BASE + "/webtoon/episode/toon/" + m[1], cover: thumb(img) });
  });
  return out;
}

function listPath(path) { return BASE + "/webtoon/" + (path === "home" ? "" : path); }
function listing(path) { return cards(html(path === "home" ? BASE + "/" : listPath(path))); }

module.exports = {
  id: "toomics",
  name: "Toomics",
  version: "1.0.0",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of the Toomics website if it moves to a new domain (default https://global.toomics.com). Your library is kept." }
  ],
  rateLimitMs: 500,

  filters: { categories: CATEGORIES },

  popularNovels: function (page) {
    return page > 1 ? [] : listing("ongoing_all");
  },

  browseNovels: function (page, f) {
    if (page > 1) return [];
    return listing(String((f && f.category) || "ongoing_all"));
  },

  // The site's own search is not usable without its per-visit credentials: filter the public listings.
  searchNovels: function (query, page) {
    if (page > 1) return [];
    var q = String(query).toLowerCase().trim();
    if (!q) return [];
    var out = [], seen = {};
    ["ongoing_all", "home"].forEach(function (p) {
      listing(p).forEach(function (c) {
        if (seen[c.url] || c.name.toLowerCase().indexOf(q) < 0) return;
        seen[c.url] = true;
        out.push(c);
      });
    });
    return out;
  },

  parseNovel: function (url) {
    var m = /toon\/(\d+)/.exec(String(url));
    if (!m) throw new Error("not a Toomics series URL: " + url);
    var doc = html(BASE + "/webtoon/episode/toon/" + m[1]);
    var name = doc.selectFirst("h2.line-clamp-3");
    var og = doc.selectFirst("meta[property=og:image]");
    var desc = doc.selectFirst("meta[name=description]");
    var info = doc.select("ul.flex.justify-start li");
    var status = "Ongoing", genres = [];
    if (info.length) {
      var s = info[0].text().trim();
      if (/^End/i.test(s)) status = "Completed";
      else if (/hiatus/i.test(s)) status = "Hiatus";
      if (info.length > 1) {
        info[1].text().split("·").forEach(function (g) { g = g.trim(); if (g) genres.push(g); });
      }
    }
    var authors = [];
    doc.select("a[href*=searchtype=author]").forEach(function (a) {
      var t = a.text().trim();
      if (t && authors.indexOf(t) < 0) authors.push(t);
    });
    var chapters = [];
    doc.select("ul.ep-list li.normal_ep").forEach(function (li) {
      var a = li.selectFirst("a.js-episode-link");
      if (!a) return;
      var label = li.selectFirst(".cell-coast .label");
      if (!label || !/^\s*FREE\s*$/i.test(label.text())) return;
      var mm = /location\.href='([^']+)'/.exec(a.attr("onclick") || "");
      if (!mm) return;
      var ep = /\/ep\/(\d+)\//.exec(mm[1]);
      var small = li.selectFirst("small");
      var n = ep ? parseInt(ep[1], 10) : chapters.length + 1;
      var cap = li.selectFirst("strong.title");
      var title = small ? small.text().trim() : "Episode " + n;
      var sub = cap ? cap.text().trim() : "";
      if (sub && sub.charAt(0) === "[") title += " " + sub;
      chapters.push({ name: title, url: SITE + mm[1], number: n });
    });
    chapters.sort(function (x, y) { return x.number - y.number; });
    var summary = desc ? desc.attr("content") || "" : "";
    return {
      name: name ? name.text().trim() : "",
      cover: og ? String(og.attr("content")).replace(/\?v=.*$/, "") : null,
      author: authors.join(", "),
      summary: summary.replace(/&rsquo;/g, "'").trim(),
      status: status,
      genres: genres,
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var doc = readerHtml(String(url));
    var pages = [];
    doc.select("img[id^=set_image_]").forEach(function (img) {
      var u = img.attr("data-src");
      if (u && /^https?:/i.test(u) && pages.indexOf(u) < 0) pages.push(u);
    });
    if (!pages.length) throw new Error("This episode has no readable images (it may be locked, need age confirmation or be removed).");
    return { headers: headers(), pages: pages };
  }
};
