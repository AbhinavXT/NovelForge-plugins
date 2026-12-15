// ComicFury (https://comicfury.com), a free host for user-made webcomics, mostly in English. Needs NovelForge
// plugin API 3 (manga sources).
//
// Lists and search come from the public search page (search.php, HTML, 30 per page; sort=1 is popularity,
// sort=2 last update). A comic's profile page gives its description, author and tags; its archive
// (/read/{slug}/archive, oldest first) lists either the comic's chapters or, if it has none, its strips (100 per
// page). A chapter is one reader chapter (its strips are read from /read/{slug}/archive/chapter/{id} and each strip
// page /read/{slug}/comics/{id} gives its image or images); a strip of an unchaptered comic is a chapter of one
// image. No login is used.
//
// Mature content: many comics carry nudity or sexual-content flags. By default the search asks the site to leave
// those out (fn=0, fs=0); the "Include mature comics" setting removes that filter, and the plugin is marked nsfw.
// The comics are in many languages; the search page has no language filter, so some non-English ones appear.

var SITE = "https://comicfury.com";
var MAX_ARCHIVE_PAGES = 100;
var MAX_STRIPS = 150; // strips read per chapter (one request each)

function html(url) { return fetchHtml(url); }

function filterParams() { return prefs.get("mature", false) ? "" : "&fn=0&fs=0"; }

function slug(url) {
  var m = /[?&]url=([^&#]+)/.exec(String(url)) || /\/read\/([^\/?#]+)/.exec(String(url));
  if (!m) throw new Error("not a ComicFury comic URL: " + url);
  return decodeURIComponent(m[1]);
}

// Strip links (/read/{slug}/comics/{id}) of an archive page.
function strips(doc, id) {
  var out = [];
  doc.select(".archive-comics a[href*=/comics/]").forEach(function (a) {
    var m = /\/comics\/(\d+)/.exec(a.attr("href"));
    if (!m) return;
    var t = a.selectFirst(".archive-comic-title");
    out.push({ name: t ? t.text().trim() : "", url: SITE + "/read/" + id + "/comics/" + m[1] });
  });
  return out;
}

function lastPage(doc, last) {
  doc.select(".archive-pages a.vfpage").forEach(function (a) { var n = parseInt(a.text(), 10); if (n > last) last = n; });
  return last;
}

function stripImages(url) {
  var out = [];
  html(url).select(".is--image-segment img").forEach(function (img) {
    var u = img.absUrl("src");
    if (u && out.indexOf(u) < 0) out.push(u);
  });
  return out;
}

function results(query, sort, page) {
  var doc = html(SITE + "/search.php?vr=1&sort=" + sort + "&page=" + page + (query ? "&query=" + encodeURIComponent(query) : "") + filterParams());
  // search.php clamps a page past the end to the last page: work out the page actually served from its Next/Previous links
  // (page 2 has no Previous link, the last page no Next link).
  var next = doc.selectFirst("a[data-url*=page=]:contains(Next Page)");
  var prev = doc.selectFirst("a[data-url*=page=]:contains(Previous Page)");
  var linked = function (a) { return parseInt(/[?&]page=(\d+)/.exec(a.attr("data-url"))[1], 10); };
  var served = next ? linked(next) - 1 : prev ? linked(prev) + 1 : 1;
  if (page > served) return [];
  var out = [];
  doc.select("div.webcomic-result").forEach(function (r) {
    var a = r.selectFirst(".webcomic-result-title a");
    var img = r.selectFirst(".webcomic-result-avatar img");
    if (!a) return;
    out.push({ name: a.text().trim(), url: SITE + "/comicprofile.php?url=" + slug(a.attr("href")),
      cover: img ? img.absUrl("src") : null });
  });
  return out;
}

module.exports = {
  id: "comicfury",
  name: "ComicFury",
  version: "1.0.0",
  site: SITE,
  lang: "en",
  api: 3,
  contentType: "manga",
  nsfw: true,
  rateLimitMs: 400,

  preferences: [
    { key: "mature", type: "switch", title: "Include mature comics", default: false,
      summary: "Show comics flagged for nudity or sexual content. Off by default." }
  ],

  filters: {
    orderBys: [{ label: "Popularity", value: "1" }, { label: "Last update", value: "2" }, { label: "Relevance", value: "0" }]
  },

  popularNovels: function (page) { return results("", 1, page); },

  browseNovels: function (page, f) { return results("", (f && f.orderBy) || "1", page); },

  searchNovels: function (query, page) { return results(query, 0, page); },

  parseNovel: function (url) {
    var id = slug(url);
    var doc = html(SITE + "/comicprofile.php?url=" + encodeURIComponent(id));
    var titleEl = doc.selectFirst(".phead .mobile-webcomic-link a");
    var body = doc.selectFirst(".profilecategory .pccontent");
    var cover = doc.selectFirst(".profile-avatar img");
    var authors = [];
    doc.select("a.authorname").forEach(function (a) { var t = a.text().trim(); if (t && authors.indexOf(t) < 0) authors.push(t); });
    var genres = [];
    doc.select("a.webcomic-profile-tag").forEach(function (a) { var t = a.text().trim(); if (t && genres.indexOf(t) < 0) genres.push(t); });
    var tags = body ? body.selectFirst(".description-tags") : null;
    if (tags) tags.remove();
    var desc = body ? body.html().replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#0?39;/g, "'")
      .replace(/\n{3,}/g, "\n\n").trim() : "";
    var status = /(^|\n)\s*Completed\b/.test(desc) ? "Completed" : /(^|\n)\s*Ongoing\b/i.test(desc) ? "Ongoing" : "Unknown";

    var chapters = [], seen = {}, last = 1;
    for (var p = 1; p <= last && p <= MAX_ARCHIVE_PAGES; p++) {
      var arc = html(SITE + "/read/" + encodeURIComponent(id) + "/archive" + (p > 1 ? "/page/" + p : ""));
      last = lastPage(arc, last);
      arc.select("a[href*=/archive/chapter/]").forEach(function (a) {
        var m = /\/archive\/chapter\/(\d+)/.exec(a.attr("href"));
        if (!m || seen["c" + m[1]]) return;
        seen["c" + m[1]] = true;
        chapters.push({ name: a.text().trim() || "Chapter " + (chapters.length + 1),
          url: SITE + "/read/" + id + "/archive/chapter/" + m[1], number: chapters.length + 1 });
      });
      strips(arc, id).forEach(function (st) {
        if (seen[st.url]) return;
        seen[st.url] = true;
        chapters.push({ name: st.name || "Page " + (chapters.length + 1), url: st.url, number: chapters.length + 1 });
      });
    }

    return {
      name: titleEl ? titleEl.text().trim() : id,
      cover: cover ? cover.absUrl("src") : null,
      author: authors.join(", "),
      summary: desc,
      status: status,
      genres: genres,
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var u = String(url), pages;
    var m = /^(.*\/read\/([^\/?#]+))\/archive\/chapter\/\d+/.exec(u);
    if (m) {
      // Chapter: list its strips (the chapter archive is paged like the main one), then read each strip page.
      var list = [], last = 1;
      for (var p = 1; p <= last && p <= MAX_ARCHIVE_PAGES && list.length < MAX_STRIPS; p++) {
        var doc = html(u.replace(/\/page\/\d+$/, "") + (p > 1 ? "/page/" + p : ""));
        last = lastPage(doc, last);
        list = list.concat(strips(doc, m[2]));
      }
      pages = [];
      list.slice(0, MAX_STRIPS).forEach(function (st) {
        stripImages(st.url).forEach(function (img) { if (pages.indexOf(img) < 0) pages.push(img); });
      });
    } else {
      pages = stripImages(u);
    }
    if (!pages.length) throw new Error("This ComicFury chapter has no images (it may be text-only, removed or age-restricted).");
    return { headers: { "Referer": SITE + "/" }, pages: pages };
  }
};
