// Kakuyomu (kakuyomu.jp): Japanese web novels. The site is a Next.js app; list,
// search and table-of-contents data come from the Apollo cache embedded in the
// page (__NEXT_DATA__), and episode text is server-rendered HTML.
//
// Novel url   https://kakuyomu.jp/works/<id>
// Chapter url https://kakuyomu.jp/works/<id>/episodes/<episodeId>

var SITE = "https://kakuyomu.jp";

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
  "Accept-Language": "ja,en;q=0.5"
};

function clean(s) { return String(s || "").replace(/\s+/g, " ").trim(); }

function uniqueTrimmed(list) {
  var out = [];
  list.forEach(function (g) { g = clean(g); if (g && out.indexOf(g) < 0) out.push(g); });
  return out;
}

function getHtml(url) { return fetchHtml(host(url), { headers: HEADERS }); }

/** The Apollo cache of a page: an object keyed by "Type:id". */
function apollo(doc) {
  var s = doc.selectFirst("script#__NEXT_DATA__");
  if (!s) throw new Error("Kakuyomu page data not found (the site layout may have changed)");
  var data = JSON.parse(s.html());
  return data.props.pageProps.__APOLLO_STATE__;
}

function ref(st, r) { return r && r.__ref ? st[r.__ref] : null; }

function authorOf(st, work) {
  var a = ref(st, work.author);
  return a ? (work.alternateAuthorName || a.activityName || a.name || null) : (work.alternateAuthorName || null);
}

function coverOf(work) {
  return work.adminCoverImageUrl || work.adminSquareImageUrl || null;
}

function workList(url) {
  var st = apollo(getHtml(url));
  var q = st.ROOT_QUERY || {};
  var out = [];
  Object.keys(q).forEach(function (k) {
    if (k.indexOf("searchWorks(") !== 0) return;
    (q[k].nodes || []).forEach(function (r) {
      var w = ref(st, r);
      if (!w || !w.id) return;
      out.push({
        name: clean(w.title),
        url: SITE + "/works/" + w.id,
        author: authorOf(st, w),
        cover: coverOf(w),
        summary: String(w.introduction || w.catchphrase || "")
      });
    });
  });
  return out;
}

function listUrl(query, order, page) {
  return SITE + "/search?" + encodeForm({ q: query || "", order: order || "popular", page: String(Math.max(1, page || 1)) });
}

module.exports = {
  id: "kakuyomu",
  name: "Kakuyomu",
  version: "1.0.1",
  site: SITE,
  api: 2,
  lang: "ja",
  rateLimitMs: 500,
  stripCredits: false,
  preferences: [
    { key: "domain", type: "text", title: "Site address", default: SITE,
      summary: "Address of Kakuyomu if it moves to a new domain (default https://kakuyomu.jp). Your library is kept." }
  ],

  filters: {
    categories: [],
    orderBys: [
      { label: "Popular", value: "popular" },
      { label: "Weekly ranking", value: "weekly_ranking" },
      { label: "Newly published", value: "published_at" },
      { label: "Recently updated", value: "last_episode_published_at" }
    ],
    tags: []
  },

  browseNovels: function (page, f) {
    return workList(listUrl("", (f && f.orderBy) || "popular", page));
  },

  popularNovels: function (page) {
    return workList(listUrl("", "popular", page));
  },

  searchNovels: function (query, page) {
    return workList(listUrl(query, "popular", page));
  },

  parseNovel: function (url) {
    var m = /\/works\/(\d+)/.exec(String(url));
    if (!m) throw new Error("Not a Kakuyomu work url: " + url);
    var id = m[1];
    var st = apollo(getHtml(SITE + "/works/" + id));
    var w = st["Work:" + id];
    if (!w) throw new Error("Work not found: " + id);

    var chapters = [];
    (w.tableOfContentsV2 || []).forEach(function (r) {
      var toc = ref(st, r);
      if (!toc) return;
      var ch = ref(st, toc.chapter);
      var prefix = ch && ch.title ? clean(ch.title) + " " : "";
      (toc.episodeUnions || []).forEach(function (er) {
        var ep = ref(st, er);
        if (!ep || !ep.id) return;
        chapters.push({
          name: prefix + clean(ep.title),
          url: SITE + "/works/" + id + "/episodes/" + ep.id,
          number: chapters.length + 1
        });
      });
    });

    var status = w.serialStatus === "COMPLETED" ? "Completed" : (w.serialStatus === "RUNNING" ? "Ongoing" : "Unknown");
    var summary = String(w.introduction || "");
    if (w.catchphrase) summary = w.catchphrase + "\n\n" + summary;
    return {
      name: clean(w.title),
      cover: coverOf(w),
      author: authorOf(st, w),
      summary: summary.trim(),
      status: status,
      genres: uniqueTrimmed(w.tagLabels || []),
      chapters: chapters
    };
  },

  parseChapter: function (url) {
    var doc = getHtml(url);
    var body = doc.selectFirst(".widget-episodeBody");
    if (!body) throw new Error("Episode text not found");
    // Furigana readings would be read out between the characters; keep the base text only.
    body.select("rt, rp").forEach(function (n) { n.remove(); });
    var out = [];
    body.select("p").forEach(function (p) {
      var t = p.text().replace(/ /g, " ").replace(/^[　 ]+/, "").replace(/\s+$/, "");
      if (t) out.push(t);
    });
    if (out.length === 0) throw new Error("Episode text is empty");
    return paragraphsToHtml(out);
  }
};
