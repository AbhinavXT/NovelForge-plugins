// Scribble Hub: original web fiction, free to read.
//
// The site is behind a Cloudflare challenge (the app solves it); the chapter list is
// loaded by an admin-ajax POST (wi_getreleases_pagination, pagenum=-1 returns all of it).
// Written from the site's known markup and not run live from the build machine, which
// Cloudflare blocks; see the repository notes.
//
//   browse   GET  /series-ranking/?sort=1&order=4&pg=N
//   search   GET  /series-finder/?sf=1&sh=<query>&sort=ratings&order=desc  (the old /?s= search now 404s)
//   details  GET  /series/<id>/<slug>/
//   chapters POST /wp-admin/admin-ajax.php  action=wi_getreleases_pagination&pagenum=-1&mypostid=<id>
//   text     GET  /read/<id>-<slug>/chapter/<chapterId>/   (#chp_raw)

var SITE = "https://www.scribblehub.com";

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
  "Accept-Language": "en-US,en;q=0.5"
};

function listFrom(doc) {
  var out = [];
  doc.select("div.search_main_box").forEach(function (box) {
    var a = box.selectFirst("div.search_title a");
    if (!a) return;
    var img = box.selectFirst("div.search_img img");
    var author = box.selectFirst("span.a_un_st a, .search_author a");
    out.push({
      name: a.text().trim(),
      url: canon(a.absUrl("href")),
      cover: img ? img.absUrl("src") : null,
      author: author ? author.text().trim() : null
    });
  });
  return out;
}

function seriesId(url) {
  var m = /\/series\/(\d+)/.exec(String(url));
  return m ? m[1] : null;
}

module.exports = {
  id: "scribblehub",
  name: "Scribble Hub",
  version: "1.0.1",
  site: SITE,
  api: 2,
  browserFetch: true,
  lang: "en",
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of Scribble Hub if it moves to a new domain (default https://www.scribblehub.com). Your library is kept." }
  ],
  rateLimitMs: 600,

  filters: {
    categories: [],
    orderBys: [
      { label: "Weekly popular", value: "1" },
      { label: "Monthly popular", value: "2" },
      { label: "All time", value: "3" },
      { label: "Newest", value: "4" }
    ],
    tags: []
  },

  browseNovels: function (page, f) {
    var sort = (f && f.orderBy) || "1";
    return listFrom(fetchHtml(host(SITE + "/series-ranking/?sort=" + sort + "&order=4&pg=" + page), { headers: HEADERS }));
  },

  popularNovels: function (page) {
    return module.exports.browseNovels(page, {});
  },

  searchNovels: function (query, page) {
    var url = SITE + "/series-finder/?sf=1&sh=" + encodeURIComponent(query) + "&sort=ratings&order=desc" + (page > 1 ? "&pg=" + page : "");
    return listFrom(fetchHtml(host(url), { headers: HEADERS }));
  },

  parseNovel: function (url) {
    var id = seriesId(url);
    if (!id) throw new Error("Not a Scribble Hub series link: " + url);
    var doc = fetchHtml(host(url), { headers: HEADERS });
    var title = doc.selectFirst("div.fic_title");
    if (!title) throw new Error("Novel not found: " + url);
    var img = doc.selectFirst("div.fic_image img");
    var author = doc.selectFirst("span.auth_name_fic");
    var desc = doc.selectFirst("div.wi_fic_desc");
    var status = null;
    doc.select("span.rnd_stats, .copyright").forEach(function (n) {
      var t = n.text();
      if (!status && /Ongoing/i.test(t)) status = "Ongoing";
      else if (!status && /Completed/i.test(t)) status = "Completed";
      else if (!status && /Hiatus/i.test(t)) status = "Hiatus";
    });

    var r = fetch(host(SITE + "/wp-admin/admin-ajax.php"), {
      method: "POST",
      headers: {
        "User-Agent": HEADERS["User-Agent"],
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "X-Requested-With": "XMLHttpRequest",
        "Referer": host(url)
      },
      body: { action: "wi_getreleases_pagination", pagenum: "-1", mypostid: id }
    });
    if (!r.ok) throw new Error("Chapter list failed: HTTP " + r.status);
    var toc = parseHtml(r.text(), host(SITE));
    var chapters = [];
    toc.select("li.toc_w a.toc_a, a.toc_a").forEach(function (a) {
      var href = a.absUrl("href");
      if (!href) return;
      chapters.push({ name: a.text().trim(), url: canon(href) });
    });
    chapters.reverse(); // the site lists newest first
    chapters.forEach(function (c, i) { c.number = i + 1; });

    return {
      name: title.text().trim(),
      cover: img ? img.absUrl("src") : null,
      author: author ? author.text().trim() : null,
      summary: desc ? desc.text().trim() : null,
      status: status,
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var doc = fetchHtml(host(url), { headers: HEADERS });
    var body = doc.selectFirst("#chp_raw");
    if (!body) throw new Error("Chapter text not found.");
    body.select("script, style, .wi_authornotes, .sp-head, .ads").forEach(function (n) { n.remove(); });
    var out = [];
    body.select("p").forEach(function (p) {
      var t = p.text().trim();
      if (t) out.push(t);
    });
    if (out.length === 0) {
      var t = body.text().trim();
      if (!t) throw new Error("Chapter is empty.");
      out.push(t);
    }
    return paragraphsToHtml(out);
  }
};
