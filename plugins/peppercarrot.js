// Pepper&Carrot (https://www.peppercarrot.com), the free(libre) open-source webcomic by David Revoy.
// Needs NovelForge plugin API 3 (manga sources).
//
// Licence: the comic is published under Creative Commons Attribution 4.0 (CC BY 4.0). Credit: David Revoy,
// www.peppercarrot.com, with the translators and proofreaders named on the site.
//
// The site is one series, so the catalogue has one title and each episode is a chapter. Episodes and page file
// names come from the project's own JSON index (0_sources/episodes-v1.json); pages are the English low-res
// images (0_sources/{episode}/low-res/en_{file}). No login and no Referer are needed.

var SITE = "https://www.peppercarrot.com";
var SERIES = SITE + "/en/webcomics/index.html";
var INDEX = SITE + "/0_sources/episodes-v1.json";
var COVER = SITE + "/data/opengraph_img/webcomics--peppercarrot__html.jpg";

function episodes() {
  var r = fetch(INDEX);
  if (!r.ok) throw new Error("Pepper&Carrot HTTP " + r.status + " for the episode index");
  return r.json().filter(function (e) { return (e.translated_languages || []).indexOf("en") >= 0; });
}

function epName(e) {
  var m = /^ep(\d+)_(.*)$/.exec(e.name);
  return m ? "Episode " + parseInt(m[1], 10) + ": " + m[2].replace(/-/g, " ") : e.name;
}

function entry() { return { name: "Pepper&Carrot", url: SERIES, cover: COVER }; }

function matches(q) { return /pepper|carrot|revoy|witch|komona/i.test(q); }

module.exports = {
  id: "peppercarrot",
  name: "Pepper&Carrot",
  version: "1.0.0",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  rateLimitMs: 300,

  popularNovels: function (page) { return page > 1 ? [] : [entry()]; },

  searchNovels: function (query, page) { return page > 1 || !matches(String(query)) ? [] : [entry()]; },

  parseNovel: function () {
    var chapters = episodes().map(function (e) {
      return { name: epName(e), url: SITE + "/en/webcomic/" + e.name + ".html", number: parseInt(e.name.slice(2), 10) };
    });
    return {
      name: "Pepper&Carrot",
      cover: COVER,
      author: "David Revoy",
      summary: "Pepper, a young witch, and her cat Carrot live in a fantasy world of potions, magic and creatures. " +
        "Free(libre) and open-source webcomic by David Revoy, licensed CC BY 4.0: credit David Revoy, www.peppercarrot.com " +
        "(and the translators named on the site).",
      status: "Ongoing",
      genres: ["Fantasy", "Comedy", "Adventure", "Open Source"],
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var m = /\/webcomic\/([^\/?#]+?)(?:\.html)?(?:[?#].*)?$/.exec(String(url));
    if (!m) throw new Error("not a Pepper&Carrot episode URL: " + url);
    var ep = episodes().filter(function (e) { return e.name === m[1]; })[0];
    if (!ep) throw new Error("Pepper&Carrot episode not found: " + m[1]);
    var keys = Object.keys(ep.pages).filter(function (k) { return /^\d+$/.test(k); })
      .sort(function (a, b) { return a - b; });
    var pages = ["title"].concat(keys).map(function (k) {
      return SITE + "/0_sources/" + ep.name + "/low-res/en_" + ep.pages[k];
    });
    return { pages: pages };
  }
};
