// Cubari (https://cubari.moe), a reader for user-supplied series. Needs NovelForge plugin API 3 (manga sources).
//
// Cubari has no catalogue: it opens a series from a link. So the browse list is empty, and Search takes a
// pasted link:
//   - a cubari.moe/read/gist/<id>/ or /read/imgur/<id>/ link (also /proxy/ or /read/api/ forms),
//   - an imgur.com/a/<id> or imgur.com/gallery/<id> album link,
//   - a raw.githubusercontent.com/... or gist.githubusercontent.com/... link to a Cubari JSON file.
// The series is read through Cubari's JSON API (/read/api/{platform}/series/{id}/). When a chapter has
// several groups, the first one is used. The images are served by the hosts the series names (imgur,
// Cubari's image service, ...); no Referer is needed.

var SITE = "https://cubari.moe";

// Site address (mirror pattern): library URLs stay on SITE; fetches use the address from settings.
function siteBase() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
var UA = { "User-Agent": "NovelForge", "Accept": "application/json" };

var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
function b64url(s) {
  // UTF-8 encode, then base64url without padding (Cubari's encoding for raw/gist paths).
  var bytes = unescape(encodeURIComponent(s)), out = "";
  for (var i = 0; i < bytes.length; i += 3) {
    var a = bytes.charCodeAt(i), b = bytes.charCodeAt(i + 1), c = bytes.charCodeAt(i + 2);
    out += B64.charAt(a >> 2) + B64.charAt(((a & 3) << 4) | ((b || 0) >> 4));
    if (i + 1 < bytes.length) out += B64.charAt(((b & 15) << 2) | ((c || 0) >> 6));
    if (i + 2 < bytes.length) out += B64.charAt(c & 63);
  }
  return out;
}

// Turns whatever the user pasted into { platform, id } or null.
function parseRef(q) {
  q = String(q || "").trim();
  var m = /\/(?:read|proxy)\/(?:api\/)?(gist|imgur|mangadex|nhentai)\/(?:series\/)?([^\/?#\s]+)/i.exec(q);
  if (m) return { platform: m[1].toLowerCase(), id: m[2] };
  m = /imgur\.com\/(?:a|gallery)\/(?:[^\/?#\s]*-)?([A-Za-z0-9]+)/i.exec(q);
  if (m) return { platform: "imgur", id: m[1] };
  m = /^https?:\/\/raw\.githubusercontent\.com\/(.+?)(?:[?#].*)?$/i.exec(q);
  if (m) return { platform: "gist", id: b64url("raw/" + m[1]) };
  m = /^https?:\/\/gist\.githubusercontent\.com\/(.+?)(?:[?#].*)?$/i.exec(q);
  if (m) return { platform: "gist", id: b64url("gist/" + m[1]) };
  return null;
}

function seriesUrl(ref) { return SITE + "/read/" + ref.platform + "/" + ref.id + "/"; }

function refOfUrl(url) {
  var m = /\/read\/([a-z]+)\/([^\/?#]+)(?:\/([^\/?#]+))?/i.exec(String(url));
  if (!m) throw new Error("not a Cubari series URL: " + url);
  return { platform: m[1], id: m[2], chapter: m[3] || null };
}

function getJson(path) {
  var r = fetch(siteBase() + path, { headers: UA });
  if (r.status === 404 || r.status === 500) throw new Error("Cubari could not load that series (HTTP " + r.status + "). Check the link and that the JSON/album is public.");
  if (!r.ok) throw new Error("Cubari HTTP " + r.status + " for " + path);
  return r.json();
}

function loadSeries(ref) { return getJson("/read/api/" + ref.platform + "/series/" + ref.id + "/"); }

function firstGroup(ch) {
  var g = ch.groups || {};
  var keys = Object.keys(g);
  if (!keys.length) return null;
  keys.sort(function (a, b) { return (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0); });
  return g[keys[0]];
}

function clean(s) { return String(s || "").replace(/\s+/g, " ").trim(); }

module.exports = {
  id: "cubari",
  name: "Cubari",
  version: "1.0.0",
  site: SITE,
  lang: "all",
  api: 3,
  contentType: "manga",
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of the Cubari website if it moves to a new domain (default https://cubari.moe). Your library is kept." }
  ],
  rateLimitMs: 500,

  // Cubari is not a catalogue: there is nothing to browse. Paste a link into Search.
  popularNovels: function (page) { return []; },

  searchNovels: function (query, page) {
    if (page > 1) return [];
    var ref = parseRef(query);
    if (!ref) return [];
    var d = loadSeries(ref);
    return [{ name: clean(d.title || d.series_name) || "Untitled", url: seriesUrl(ref), cover: d.cover || null }];
  },

  parseNovel: function (url) {
    var ref = refOfUrl(url);
    var d = loadSeries(ref);
    var chapters = [];
    var keys = Object.keys(d.chapters || {});
    keys.forEach(function (k, i) {
      var c = d.chapters[k];
      if (!firstGroup(c)) return;
      var n = parseFloat(String(k).replace(/-/g, "."));
      var title = clean(c.title);
      var name = "Chapter " + k + (title && title.toLowerCase() !== ("chapter " + k) ? " - " + title : "");
      var ch = { name: name, url: seriesUrl(ref) + encodeURIComponent(k) + "/" };
      if (!isNaN(n)) ch.number = n;
      var rd = c.release_date;
      if (rd && typeof rd === "object") rd = rd[Object.keys(rd)[0]];
      if (rd && !isNaN(Number(rd))) ch.date = new Date(Number(rd) * 1000).toISOString();
      chapters.push({ ch: ch, n: isNaN(n) ? -1 : n, i: i });
    });
    chapters.sort(function (a, b) { return a.n - b.n || a.i - b.i; });
    var summary = clean(d.description) === "No description." ? "" : String(d.description || "").trim();
    return {
      name: clean(d.title || d.series_name) || "Untitled",
      cover: d.cover || null,
      author: [d.author, d.artist].filter(function (x, i, a) { return x && x !== "Unknown" && a.indexOf(x) === i; }).join(", "),
      summary: summary,
      status: "Unknown",
      genres: [],
      chapters: chapters.map(function (x) { return x.ch; })
    };
  },

  parseChapter: function (url) {
    var ref = refOfUrl(url);
    if (!ref.chapter) throw new Error("not a Cubari chapter URL: " + url);
    var key = decodeURIComponent(ref.chapter);
    var d = loadSeries(ref);
    var c = (d.chapters || {})[key];
    if (!c) throw new Error("Chapter " + key + " not found");
    var g = firstGroup(c);
    var imgs = [];
    if (typeof g === "string") {
      // A proxy path (e.g. /proxy/api/imgur/chapter/<id>/) that returns the image list.
      var path = g.charAt(0) === "/" ? g : "/" + g;
      var list = getJson(path.replace(/^\/proxy\//, "/read/"));
      list.forEach(function (x) { imgs.push(typeof x === "string" ? x : x && x.src); });
    } else if (g && g.length !== undefined) {
      g.forEach(function (x) { imgs.push(typeof x === "string" ? x : x && x.src); });
    }
    imgs = imgs.filter(function (u) { return u; });
    if (!imgs.length) throw new Error("This Cubari chapter has no pages");
    return { headers: { "User-Agent": "NovelForge" }, pages: imgs };
  }
};
