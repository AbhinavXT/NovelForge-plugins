// Rizz Fables (https://rizzfables.com), manhwa. Needs NovelForge plugin API 3 (manga sources).
//
// The site looks like a MangaThemesia (WordPress) theme but runs on a custom backend, so this
// plugin follows the site's own requests rather than the theme's:
//   - catalog and search: its JSON endpoints POST /Index/filter_series and POST /Index/live_search
//     (the same calls the site's own filter and search box make); the catalog is one list of all
//     series, paged here 20 at a time.
//   - details and chapter list: the series page HTML (/series/..); the synopsis is a JS string there.
//   - chapter pages: the images in #readerarea of the chapter page (/chapter/..).
// Chapter images come from cdn.55779955.xyz and need no Referer. No premium or locked chapters were
// found on the site. All of the site-specific bits are the constants below.

var SITE = "https://rizzfables.com";

// Site address (mirror pattern): library URLs stay on SITE; fetches use the address from settings and
// links read back from the mirror are mapped to SITE again.
function base() {
  var d = String(prefs.get("domain", SITE) || "").trim().replace(/\/+$/, "");
  if (!d) return SITE;
  return /^https?:\/\//i.test(d) ? d : "https://" + d;
}
function host(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(SITE) === 0 ? b + u.slice(SITE.length) : u; }
function canon(url) { var b = base(), u = String(url); return b !== SITE && u.indexOf(b) === 0 ? SITE + u.slice(b.length) : u; }
var SERIES_PATH = "/series/r2311170-";   // series URL prefix; the slug follows
var LIST_API = SITE + "/Index/filter_series";
var SEARCH_API = SITE + "/Index/live_search";
var IMAGES = "/assets/images/";
var PAGE_SIZE = 20;
var UA = { "User-Agent": "NovelForge" };
var FORM = { "User-Agent": "NovelForge", "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", "Accept": "application/json" };

// [name, id] from the genre filter on /series/.
var GENRES = [
  ["Abilities", "2"], ["Action", "3"], ["Adaptation", "4"], ["Adventure", "5"], ["Another Chance", "6"], ["Apocalypse", "7"], ["Based On A Novel", "8"], ["Cheat", "9"], ["Comedy", "10"], ["Conspiracy", "11"], ["Cultivation", "12"], ["Demon", "13"], ["Demon King", "14"], ["Dragon", "15"], ["Drama", "16"], ["Drop", "17"], ["Dungeon", "18"], ["Dungeons", "19"], ["Fantasy", "20"], ["Game", "21"], ["Genius", "22"], ["Ghosts", "23"], ["Harem", "24"], ["Hero", "25"], ["Hidden Identity", "26"], ["HighFantasy", "27"], ["Historical", "28"], ["Horror", "29"], ["Isekai", "30"], ["Kingdom Building", "31"], ["Korean", "32"], ["Magic", "33"], ["Manhwa", "34"], ["Martial Arts", "35"], ["Mature", "36"], ["Mecha", "37"], ["Medical", "38"], ["Military", "39"], ["Misunderstanding", "40"], ["MMORPG", "41"], ["Monster", "42"], ["Murim", "43"], ["Mystery", "44"], ["Necromancer", "45"], ["Noble", "46"], ["Overpowered", "47"], ["Parody", "48"], ["Pets", "49"], ["Psycho", "50"], ["Psychological", "51"], ["Rebirth", "52"], ["Reincarnation", "53"], ["Returner", "54"], ["Revenge", "55"], ["Romance", "56"], ["School Life", "57"], ["Sci-fi", "58"], ["Seinen", "59"], ["Shota", "60"], ["Shounen", "61"], ["Slice of Life", "62"], ["Spirits", "63"], ["Strategy", "64"], ["Supernatural", "65"], ["Survival", "66"], ["System", "67"], ["Time Control", "68"], ["Tower", "69"], ["Tragedy", "70"], ["Video Game", "71"], ["Virtual Reality", "72"], ["War", "73"], ["Weak To Strong", "74"], ["Webtoon", "75"], ["Wuxia", "76"], ["Xianxia", "77"], ["Zombies", "78"], ["Thriller", "79"], ["Bullying", "81"]
];

function opts(list) { return list.map(function (p) { return { label: p[0], value: p[1] }; }); }

function clean(s) { return String(s || "").replace(/\s+/g, " ").trim(); }

// The JSON endpoints carry no slug, so series URLs are rebuilt from titles with the site's rule:
// lowercase, apostrophes dropped, every other run of non-alphanumerics becomes one hyphen.
// Checked against all 87 links on /series/ (including "Hunter's", "I'm", "Don't ... I'll").
function slug(title) {
  return String(title).toLowerCase().replace(/['\u2019`]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function item(r) {
  return { name: r.title, url: SITE + SERIES_PATH + slug(r.title), cover: r.image_url ? base() + IMAGES + r.image_url : null };
}

function post(url, body) {
  var r = fetch(host(url), { method: "POST", headers: FORM, body: body });
  if (!r.ok) throw new Error("Rizz Fables HTTP " + r.status);
  var j = r.json();
  return Array.isArray(j) ? j : [];
}

function list(page, f) {
  f = f || {};
  var body = "StatusValue=" + encodeURIComponent(f.status || "all") + "&TypeValue=" + encodeURIComponent(f.type || "all") +
    "&OrderValue=" + encodeURIComponent(f.order || "popular") + (f.genre ? "&genres_checked%5B%5D=" + encodeURIComponent(f.genre) : "&genres_checked=");
  var all = post(LIST_API, body);
  var from = (page - 1) * PAGE_SIZE;
  return all.slice(from, from + PAGE_SIZE).map(item);
}

// "var description = "...";" holds the synopsis as a JSON-style string (markdown).
function synopsis(html) {
  var m = /var description = ("(?:[^"\\]|\\.)*");/.exec(html);
  if (!m) return "";
  try {
    return clean(String(JSON.parse(m[1])).replace(/\[break\]/g, "\n").replace(/\[video:[^\]]*\]/g, "").replace(/[*_`#>]+/g, ""));
  } catch (e) { return ""; }
}

function imptdt(doc, label) {
  var rows = doc.select(".tsinfo .imptdt");
  for (var i = 0; i < rows.length; i++) {
    var t = clean(rows[i].text());
    if (t.toLowerCase().indexOf(label.toLowerCase() + " ") === 0) return t.substring(label.length + 1).trim();
  }
  return "";
}

module.exports = {
  id: "rizzfables",
  name: "Rizz Fables",
  version: "1.1.0",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of Rizz Fables if it moves to a new domain (default https://rizzfables.com). Your library is kept; the chapter image server is unchanged." }
  ],
  rateLimitMs: 500,

  filters: {
    categories: [{ label: "Any type", value: "" }, { label: "Manga", value: "manga" }, { label: "Manhwa", value: "manhwa" },
      { label: "Manhua", value: "manhua" }, { label: "Comic", value: "comic" }],
    orderBys: [{ label: "Popular", value: "popular" }, { label: "Latest update", value: "update" },
      { label: "Newest", value: "latest" }, { label: "Title A-Z", value: "title" }, { label: "Title Z-A", value: "titlereverse" }],
    tags: [{ label: "Any", value: "" },
      { label: "Status: Ongoing", value: "status:ongoing" }, { label: "Status: Completed", value: "status:completed" },
      { label: "Status: Hiatus", value: "status:hiatus" }, { label: "Status: Season end", value: "status:season" }
    ].concat(opts(GENRES))
  },

  browseNovels: function (page, f) {
    f = f || {};
    var t = String(f.tag || "");
    return list(page, {
      type: f.category || "all", order: f.orderBy || "popular",
      status: t.indexOf("status:") === 0 ? t.substring(7) : "all",
      genre: t && t.indexOf("status:") !== 0 ? t : ""
    });
  },

  popularNovels: function (page) { return list(page, { order: "popular" }); },

  searchNovels: function (query, page) {
    // live_search returns the matches in one go (no paging).
    if (page > 1) return [];
    return post(SEARCH_API, "search_value=" + encodeURIComponent(query)).map(item);
  },

  parseNovel: function (url) {
    var res = fetch(host(url), { headers: UA });
    if (!res.ok) throw new Error("Rizz Fables HTTP " + res.status + " for " + url);
    var html = res.text();
    var doc = parseHtml(html, host(url));
    var h1 = doc.selectFirst("h1.entry-title");
    if (!h1) throw new Error("Not a Rizz Fables series page: " + url);
    var img = doc.selectFirst(".thumb img");
    var status = clean(imptdt(doc, "Status")).toLowerCase();
    var author = [imptdt(doc, "Author"), imptdt(doc, "Artist")].filter(function (x, i, a) { return x && a.indexOf(x) === i; });
    var genres = doc.select(".mgen a").map(function (a) { return clean(a.text()); }).filter(function (x) { return x; });

    var chapters = [];
    doc.select("#chapterlist li").forEach(function (li) {
      var a = li.selectFirst("a");
      if (!a || !a.absUrl("href")) return;
      var num = li.selectFirst(".chapternum");
      var name = clean(num ? num.text() : "Chapter " + li.attr("data-num"));
      var n = parseFloat(li.attr("data-num"));
      var ch = { name: name, url: canon(a.absUrl("href")) };
      if (!isNaN(n)) ch.number = n;
      chapters.push(ch);
    });
    chapters.reverse(); // the site lists newest first; the app wants oldest first

    return {
      name: clean(h1.text()),
      cover: img ? img.absUrl("src") : null,
      author: author.join(", "),
      summary: synopsis(html) + (genres.length ? "\n\nGenres: " + genres.join(", ") : ""),
      status: status === "ongoing" ? "Ongoing" : status === "completed" ? "Completed" : status === "hiatus" ? "Hiatus" : status ? status : "Unknown",
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var doc = fetchHtml(host(url), { headers: UA });
    var pages = [];
    doc.select("#readerarea img").forEach(function (img) {
      var u = img.absUrl("src") || img.absUrl("data-src");
      // Every chapter also embeds one promo banner from cdn.rizzfables.com, a host that answers HTTP 526
      // (invalid certificate) and would fail the whole chapter download; real pages live on the other CDN.
      if (u && !/^https?:\/\/cdn\.rizzfables\.com\//i.test(u) && pages.indexOf(u) < 0) pages.push(u);
    });
    if (!pages.length) throw new Error("Rizz Fables returned no pages for this chapter");
    return { headers: { "User-Agent": "NovelForge" }, pages: pages };
  }
};
