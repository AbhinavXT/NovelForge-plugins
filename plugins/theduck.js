// The Duck (https://www.theduckwebcomics.com, formerly DrunkDuck), a free host for user-made webcomics, mostly in
// English. Needs NovelForge plugin API 3 (manga sources).
//
// The comic search page (/search/?search=...&page=N, 25 comics per page, HTML) is both the browse list (empty query,
// the site's default order) and the search; a page past the end is empty. A comic's front page (/{slug}/) has its
// description (meta tag), the current strip image and a page dropdown listing every strip (newest first, one request
// for the whole archive); each strip is one chapter of one image (/{slug}/{pageId}/). No login is used.
//
// Mature content: search results show a rating (Everyone, Teen, Mature, Adult). Mature and Adult comics are left out
// unless the "Include mature comics" setting is on, and the plugin is marked nsfw. Some comics are not in English.

var SITE = "https://www.theduckwebcomics.com";

function html(url) { return fetchHtml(url); }

function slug(url) {
  var m = /^https?:\/\/[^\/]+\/([^\/?#]+)/.exec(String(url));
  if (!m || /^(search|user|news|forum|static|media)$/.test(m[1])) throw new Error("not a Duck comic URL: " + url);
  return m[1];
}

function results(query, page) {
  var out = [];
  for (var i = 0; i < 4 && !out.length; i++) {
    var r = pageResults(query, page + i);
    if (!r.raw) break; // the site page itself was empty
    out = r.out;
  }
  return out;
}

function pageResults(query, page) {
  var doc = html(SITE + "/search/?search=" + encodeURIComponent(query) + (page > 1 ? "&page=" + page : ""));
  var mature = prefs.get("mature", false), out = [], raw = 0;
  doc.select("a.size24").forEach(function (a) {
    var href = a.attr("href");
    if (!/^\/[^\/]+\/$/.test(href)) return;
    var p2 = a.parent(), p3 = p2 && p2.parent(), box = p3 && p3.parent();
    if (!box) return;
    raw++;
    var meta = box.selectFirst("span.darkgray");
    if (!mature && meta && /^(Mature|Adult)/.test(meta.text().trim())) return;
    var img = box.selectFirst("img");
    var cover = img ? img.absUrl("src") : null;
    out.push({ name: a.text().trim(), url: SITE + href, cover: cover && cover.indexOf("avatar-generic") < 0 ? cover : null });
  });
  return { out: out, raw: raw };
}

module.exports = {
  id: "theduck",
  name: "The Duck",
  version: "1.0.0",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  nsfw: true,
  rateLimitMs: 400,

  preferences: [
    { key: "mature", type: "switch", title: "Include mature comics", default: false,
      summary: "Show comics rated Mature or Adult. Off by default." }
  ],

  popularNovels: function (page) { return results("", page); },

  searchNovels: function (query, page) { return results(query, page); },

  parseNovel: function (url) {
    var id = slug(url);
    var doc = html(SITE + "/" + id + "/");
    var title = doc.selectFirst("#titleofcomic h1");
    var desc = doc.selectFirst("meta[name=description]");
    var author = doc.selectFirst("#author_note_holder p.info a");
    var cover = doc.selectFirst("meta[property=og:image]");
    var chapters = [];
    doc.select("#page_dropdown option").forEach(function (o) {
      chapters.push({ name: o.text().replace(/^\s*-\s*/, "").trim(), url: SITE + "/" + id + "/" + o.attr("value") + "/" });
    });
    chapters.reverse(); // the dropdown is newest first
    chapters.forEach(function (c, i) { c.number = i + 1; if (!c.name) c.name = "Page " + (i + 1); });
    return {
      name: title ? title.text().trim() : id.replace(/_/g, " "),
      cover: cover ? cover.absUrl("content") || SITE + cover.attr("content") : null,
      author: author ? author.text().trim() : "",
      summary: desc ? desc.attr("content").trim() : "",
      status: "Unknown",
      genres: [],
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var pages = [];
    html(String(url)).select("#comic img").forEach(function (img) {
      var u = img.absUrl("src");
      if (u && pages.indexOf(u) < 0) pages.push(u);
    });
    if (!pages.length) throw new Error("This Duck page has no image (it may be removed or text-only).");
    return { headers: { "Referer": SITE + "/" }, pages: pages };
  }
};
