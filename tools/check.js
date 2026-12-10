// Validates every plugin listed in index.json in the engine NovelForge
// uses: Rhino 1.7.15, interpreted, ES6 language level. Run from the
// repository root:
//
//   java -jar rhino-1.7.15.jar -opt -1 -version 200 tools/check.js
//
// Loading a plugin must not touch the network or the DOM, so those
// globals throw here. Exits non-zero on any problem.

var REQUIRED = ["popularNovels", "searchNovels", "parseNovel", "parseChapter"];
var GLOBALS = ["fetch", "fetchText", "fetchHtml", "parseHtml", "encodeForm", "escapeHtml", "paragraphsToHtml", "aesGcmDecrypt"];
var errors = [];

function fail(where, message) {
  errors.push(where + ": " + message);
}

function loadPlugin(source, file) {
  var notAllowed = function () { throw new Error("network/DOM calls are not allowed while a plugin loads"); };
  var quiet = function () {};
  var fn = new Function(["module", "exports", "console"].concat(GLOBALS).join(","), source + "\n;return module.exports;");
  var module = { exports: {} };
  var args = [module, module.exports, { log: quiet, info: quiet, warn: quiet, error: quiet }];
  GLOBALS.forEach(function () { args.push(notAllowed); });
  return fn.apply(null, args);
}

var index;
try {
  index = JSON.parse(readFile("index.json"));
} catch (e) {
  fail("index.json", "not valid JSON: " + e.message);
  index = [];
}
if (!Array.isArray(index)) fail("index.json", "must be a JSON array");

var seen = {};
var listed = {};
(Array.isArray(index) ? index : []).forEach(function (entry, i) {
  var where = "index.json[" + i + "]" + (entry && entry.id ? " (" + entry.id + ")" : "");
  ["id", "name", "site", "lang", "version", "url"].forEach(function (k) {
    if (typeof entry[k] !== "string" || !entry[k].trim()) fail(where, "missing \"" + k + "\"");
  });
  if (entry.sourceId !== undefined) fail(where, "\"sourceId\" is only honoured in the app's bundled index; remove it");
  if (seen[entry.id]) fail(where, "duplicate id");
  seen[entry.id] = true;
  if (!/^\d+\.\d+\.\d+$/.test(entry.version || "")) fail(where, "version must look like 1.2.3");
  if (!/^https:\/\//.test(entry.site || "")) fail(where, "site must be an https URL");
  if (!/^plugins\/[a-z0-9.-]+\.js$/.test(entry.url || "")) fail(where, "url must be plugins/<name>.js");
  listed[entry.url] = true;

  var source;
  try {
    source = readFile(entry.url);
  } catch (e) {
    source = null;
  }
  if (!source) {
    fail(where, entry.url + " not found");
    return;
  }

  var exp;
  try {
    exp = loadPlugin(source, entry.url);
  } catch (e) {
    fail(entry.url, "failed to load: " + e);
    return;
  }
  if (!exp || typeof exp !== "object") {
    fail(entry.url, "module.exports is not an object");
    return;
  }
  ["id", "name", "version", "site"].forEach(function (k) {
    if (exp[k] !== entry[k]) fail(entry.url, "exports." + k + " is " + JSON.stringify(exp[k]) + ", index says " + JSON.stringify(entry[k]));
  });
  if ((exp.lang || "en") !== entry.lang) fail(entry.url, "exports.lang is " + JSON.stringify(exp.lang) + ", index says " + JSON.stringify(entry.lang));
  REQUIRED.forEach(function (f) {
    if (typeof exp[f] !== "function") fail(entry.url, "missing function " + f + "()");
  });
  if (exp.filters !== undefined) {
    if (typeof exp.browseNovels !== "function") fail(entry.url, "has filters but no browseNovels()");
    ["categories", "orderBys", "tags"].forEach(function (k) {
      var list = exp.filters[k];
      if (list === undefined) return;
      if (!Array.isArray(list)) return fail(entry.url, "filters." + k + " must be an array");
      list.forEach(function (o, j) {
        if (!o || typeof o.value !== "string") fail(entry.url, "filters." + k + "[" + j + "].value must be a string");
      });
    });
  }
  if (exp.rateLimitMs !== undefined && !(typeof exp.rateLimitMs === "number" && exp.rateLimitMs >= 0 && exp.rateLimitMs <= 10000)) {
    fail(entry.url, "rateLimitMs must be a number from 0 to 10000");
  }
});

// Every plugin file should be listed, or it is never offered to users.
var dir = new java.io.File("plugins");
var files = dir.list() || [];
for (var f = 0; f < files.length; f++) {
  var name = String(files[f]);
  if (/\.js$/.test(name) && !listed["plugins/" + name]) fail("plugins/" + name, "not listed in index.json");
}

// ---- fixture cases ---------------------------------------------------------
// fixtures/cases.json lists parse checks that run a plugin against saved pages or JSON (no network):
//   { "plugin": "royalroad", "fn": "parseNovel", "url": "...", "pages": { "<url or URL prefix>": "fixtures/x.html" },
//     "genres": ["Action"], "related": ["Name"] }
// They need jsoup on the classpath (see README); without it they are skipped.
function runFixtureCases() {
  var cases;
  try { cases = JSON.parse(readFile("fixtures/cases.json")); } catch (e) { return; }
  var Jsoup;
  try { Jsoup = Packages.org.jsoup.Jsoup; Jsoup.parse("<p>x</p>"); } catch (e) { print("fixture cases skipped: jsoup is not on the classpath"); return; }

  function wrap(el) {
    if (el === null || el === undefined) return null;
    return {
      select: function (q) { var out = []; var it = el.select(q).iterator(); while (it.hasNext()) out.push(wrap(it.next())); return out; },
      selectFirst: function (q) { return wrap(el.selectFirst(q)); },
      text: function () { return String(el.text()); },
      ownText: function () { return String(el.ownText()); },
      wholeText: function () { return String(el.wholeText()); },
      html: function () { return String(el.html()); },
      attr: function (k) { return String(el.attr(k)); },
      absUrl: function (k) { return String(el.absUrl(k)); },
      hasClass: function (c) { return !!el.hasClass(c); },
      parent: function () { return wrap(el.parent()); },
      next: function () { return wrap(el.nextElementSibling()); },
      remove: function () { el.remove(); }
    };
  }
  function parse(html, base) { return wrap(Jsoup.parse(String(html), String(base || ""))); }

  cases.forEach(function (c, i) {
    var where = "fixtures/cases.json[" + i + "] (" + c.plugin + "." + c.fn + ")";
    function page(url) {
      // The longest fixture key that prefixes the requested URL wins, so query strings need not be spelled out.
      var f = null, best = -1;
      Object.keys(c.pages).forEach(function (k) { if (String(url).indexOf(k) === 0 && k.length > best) { f = c.pages[k]; best = k.length; } });
      if (!f) throw new Error("no fixture page for " + url);
      return readFile(f);
    }
    var res = function (url) {
      var body = page(url);
      return { ok: true, status: 200, text: function () { return body; }, json: function () { return JSON.parse(body); } };
    };
    var globals = {
      fetch: function (url) { return res(url); },
      fetchText: function (url) { return page(url); },
      fetchHtml: function (url) { return parse(page(url), url); },
      parseHtml: parse,
      encodeForm: function (o) { return Object.keys(o).map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(o[k]); }).join("&"); },
      escapeHtml: String, paragraphsToHtml: String, aesGcmDecrypt: String
    };
    try {
      var src = readFile("plugins/" + c.plugin + ".js");
      var names = ["module", "exports", "console", "prefs"].concat(Object.keys(globals));
      var fn = new Function(names.join(","), src + "\n;return module.exports;");
      var module = { exports: {} };
      var quiet = function () {};
      var prefs = { get: function (k, d) { return d; } };
      var exp = fn.apply(null, [module, module.exports, { log: quiet, info: quiet, warn: quiet, error: quiet }, prefs].concat(Object.keys(globals).map(function (k) { return globals[k]; })));
      var out = exp[c.fn](c.url);
      if (c.genres) {
        var got = JSON.stringify(out.genres);
        if (got !== JSON.stringify(c.genres)) fail(where, "genres " + got + ", expected " + JSON.stringify(c.genres));
      }
      if (c.related) {
        var names2 = out.map(function (n) { return n.name; });
        if (JSON.stringify(names2) !== JSON.stringify(c.related)) fail(where, "related " + JSON.stringify(names2) + ", expected " + JSON.stringify(c.related));
        out.forEach(function (n) { if (!n.url) fail(where, "related item without url: " + n.name); });
      }
      if (c.genres === undefined && c.related === undefined) fail(where, "case checks nothing");
    } catch (e) {
      fail(where, "threw " + e);
    }
  });
  print("fixture cases: " + cases.length);
}
runFixtureCases();

if (errors.length) {
  print(errors.length + " problem(s):");
  errors.forEach(function (e) { print("  " + e); });
  java.lang.System.exit(1);
}
print("OK: " + index.length + " plugins");
