// Archive of Our Own (archiveofourown.org): fan fiction.
//
//   novel   ao3_<workId>
//   chapter ao3_<workId>_<chapterId>   (one-chapter works use the work id as chapter id)
//
// Browse and search are limited to English works (language_id=en). view_adult=true skips the
// adult-content interstitial. AO3 has no cover images, so cover is null.

var SITE = "https://archiveofourown.org";

var HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.5"
};

function get(url) {
  try {
    var r = fetch(url + (url.indexOf("?") >= 0 ? "&" : "?") + "view_adult=true", { headers: HEADERS });
    if (!r.ok) {
      console.error("Request failed: " + r.status + " " + url);
      return null;
    }
    return parseHtml(r.text(), url);
  } catch (e) {
    console.error("fetch error: " + e.message);
    return null;
  }
}

function clean(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }
function text(n) { return n ? clean(n.text()) : null; }
function workId(url) { var m = /\/works\/(\d+)/.exec(url); return m ? m[1] : ""; }
function chapterId(url) { var m = /\/chapters\/(\d+)/.exec(url); return m ? m[1] : ""; }

function listWorks(url) {
  var doc = get(url);
  var out = [];
  if (!doc) return out;
  doc.select("li.work.blurb").forEach(function (li) {
    var a = li.selectFirst("h4.heading a[href*=/works/]");
    var id = a ? workId(a.attr("href") || "") : "";
    if (!id) return;
    var au = li.selectFirst("a[rel=author]");
    // Chapters: "posted/total" ("?" total while unplanned). Complete when posted equals total.
    var cm = /(\d+)\s*\/\s*(\d+|\?)/.exec(text(li.selectFirst("dd.chapters")) || "");
    var item = {
      id: "ao3_" + id,
      name: clean(a.text()),
      url: SITE + "/works/" + id,
      author: au ? clean(au.text()) : "Anonymous",
      cover: null,
      summary: text(li.selectFirst("blockquote.summary")) || ""
    };
    if (cm) {
      item.status = cm[1] === cm[2] ? "Completed" : "Ongoing";
      item.chapterCount = parseInt(cm[1], 10);
    }
    var tags = uniq(li.select("h5.fandoms a.tag, li.freeforms a.tag").map(function (a) { return a.text(); })).slice(0, 25);
    if (tags.length) item.genres = tags;
    out.push(item);
  });
  return out;
}

function searchUrl(page, query, sort) {
  return SITE + "/works/search?work_search%5Blanguage_id%5D=en&work_search%5Bsort_column%5D=" + (sort || "kudos_count") +
    "&work_search%5Bquery%5D=" + encodeURIComponent(query || "") + "&page=" + Math.max(1, page);
}

function uniq(list) {
  var out = [];
  list.forEach(function (g) { g = clean(g); if (g && out.indexOf(g) < 0) out.push(g); });
  return out;
}

module.exports = {
  id: "ao3",
  name: "Archive of Our Own",
  version: "1.1.0",
  site: SITE,
  lang: "en",
  nsfw: true,
  // Be gentle: AO3 answers 429 when hit quickly.
  rateLimitMs: 5000,

  filters: {
    orderBys: [
      { label: "Most Kudos", value: "kudos_count" },
      { label: "Latest Updates", value: "revised_at" },
      { label: "Most Hits", value: "hits" },
      { label: "Most Bookmarks", value: "bookmarks_count" },
      { label: "Most Words", value: "word_count" }
    ]
  },

  browseNovels: function (page, f) {
    return listWorks(searchUrl(page, "", f && f.orderBy));
  },

  popularNovels: function (page) {
    return listWorks(searchUrl(page, "", "kudos_count"));
  },

  searchNovels: function (query) {
    return listWorks(searchUrl(1, query, "_score"));
  },

  parseNovel: function (url) {
    var id = workId(url);
    if (!id) return null;
    var doc = get(SITE + "/works/" + id);
    if (!doc) return null;
    var title = text(doc.selectFirst("h2.title"));
    if (!title) return null;

    var summary = doc.selectFirst(".summary blockquote.userstuff");
    var status = "Unknown";
    var chaps = text(doc.selectFirst("dd.chapters")) || "";
    var m = /(\d+)\s*\/\s*(\d+|\?)/.exec(chaps);
    if (m) status = m[1] === m[2] ? "Completed" : "Ongoing";

    var chapters = [];
    var nav = get(SITE + "/works/" + id + "/navigate");
    if (nav) {
      nav.select("ol.chapter.index li a[href*=/chapters/]").forEach(function (a, i) {
        chapters.push({
          id: "ao3_" + id + "_" + chapterId(a.attr("href")),
          number: i + 1,
          name: clean(a.text()),
          url: SITE + "/works/" + id + "/chapters/" + chapterId(a.attr("href"))
        });
      });
    }
    // One-chapter works may list no chapter ids: the work page is the chapter.
    if (chapters.length === 0) {
      chapters.push({ id: "ao3_" + id + "_" + id, number: 1, name: title, url: SITE + "/works/" + id });
    }

    return {
      id: "ao3_" + id,
      name: title,
      author: text(doc.selectFirst("h3.byline")) || "Anonymous",
      cover: null,
      summary: summary ? clean(summary.text()) : "",
      status: status,
      genres: uniq(doc.select("dd.fandom a.tag, dd.freeform a.tag").map(function (a) { return a.text(); })).slice(0, 25),
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var doc = get(url);
    if (!doc) return null;
    var content = doc.selectFirst("#chapters div.userstuff.module") || doc.selectFirst("div.userstuff.module");
    if (!content) return null;
    content.select("h3.landmark, script, style").forEach(function (n) { n.remove(); });
    if (content.select("p").length > 0) return content.html();
    return "<p>" + content.text() + "</p>";
  }
};
