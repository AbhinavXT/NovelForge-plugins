// Dynasty Reader (https://dynasty-scans.com), yuri manga and scanlations. Needs NovelForge plugin API 3 (manga sources).
//
// Series and chapters are read from the site's JSON (/series/<permalink>.json, /chapters/<permalink>.json); the
// catalogue and search are its plain HTML (/series?view=cover, /search). Everything is free. The site mixes
// all-ages and explicit titles (tags such as Smut), so the plugin is marked nsfw.

var SITE = "https://dynasty-scans.com";
var UA = { "User-Agent": "NovelForge" };

function abs(p) { p = String(p || ""); return p.charAt(0) === "/" ? SITE + p : p; }
function permalink(url) {
  var m = /\/(?:series|chapters)\/([^\/?#.]+)/.exec(String(url));
  if (!m) throw new Error("not a Dynasty Reader URL: " + url);
  return m[1];
}
function getJson(path) {
  var r = fetch(SITE + path, { headers: UA });
  if (!r.ok) throw new Error("Dynasty Reader HTTP " + r.status + " for " + path);
  return r.json();
}

// The cover view lists the whole catalogue grouped by letter; it is paged by ?page.
function popular(page) {
  var doc = fetchHtml(SITE + "/series?view=cover&page=" + page, { headers: UA });
  var out = [];
  doc.select("a.thumbnail[href^=/series/]").forEach(function (a) {
    var img = a.selectFirst("img"), cap = a.selectFirst(".caption");
    out.push({ name: cap ? cap.text().trim() : "", url: SITE + a.attr("href"), cover: img ? abs(img.attr("src")) : null });
  });
  return out;
}

module.exports = {
  id: "dynasty",
  name: "Dynasty Reader",
  version: "1.0.0",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  nsfw: true,
  rateLimitMs: 500,

  popularNovels: function (page) { return popular(page); },

  searchNovels: function (query, page) {
    var doc = fetchHtml(SITE + "/search?q=" + encodeURIComponent(query) + "&classes%5B%5D=Series&page=" + page, { headers: UA });
    var seen = {}, out = [];
    doc.select("a.name[href^=/series/]").forEach(function (a) {
      var u = SITE + a.attr("href");
      if (seen[u]) return;
      seen[u] = true;
      out.push({ name: a.text().trim(), url: u, cover: null });
    });
    return out;
  },

  parseNovel: function (url) {
    var id = permalink(url);
    var d = getJson("/series/" + id + ".json");
    var genres = [], authors = [], status = "Unknown";
    (d.tags || []).forEach(function (t) {
      if (t.type === "General") genres.push(t.name);
      else if (t.type === "Author") authors.push(t.name);
      else if (t.type === "Status") status = { "Ongoing": "Ongoing", "Completed": "Completed", "Dropped": "Dropped", "On Hiatus": "Hiatus" }[t.name] || "Unknown";
    });
    var chapters = [];
    (d.taggings || []).forEach(function (t) {
      if (!t.permalink) return; // volume headers
      var ch = { name: t.title, url: SITE + "/chapters/" + t.permalink };
      var n = /ch(\d+(?:[._]\d+)?)$/.exec(t.permalink);
      if (n) ch.number = parseFloat(n[1].replace("_", "."));
      if (t.released_on) ch.date = t.released_on;
      chapters.push(ch);
    });
    var summary = String(d.description || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n\n").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, "\"").replace(/&#39;|&#x27;/g, "'").trim();
    return {
      name: d.name,
      cover: d.cover ? abs(d.cover) : null,
      author: authors.join(", "),
      summary: summary,
      status: status,
      genres: genres,
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var d = getJson("/chapters/" + permalink(url) + ".json");
    var pages = (d.pages || []).map(function (p) { return abs(p.url); });
    if (!pages.length) throw new Error("Dynasty Reader returned no pages for this chapter");
    return { headers: { "Referer": SITE + "/", "User-Agent": "NovelForge" }, pages: pages };
  }
};
