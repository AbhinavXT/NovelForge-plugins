// Rebuilds plugins/<id>.js from templates/madara.js and templates/madara-sites.json.
// Usage (repository root): node templates/madara-gen.js [id ...]   (no ids: every site)
var fs = require("fs");
var path = require("path");
var dir = __dirname;
var body = fs.readFileSync(path.join(dir, "madara.js"), "utf8");
var sites = JSON.parse(fs.readFileSync(path.join(dir, "madara-sites.json"), "utf8"));
var only = process.argv.slice(2);

sites.forEach(function (s) {
  if (only.length && only.indexOf(s.id) < 0) return;
  var notes = (s.notes || []).map(function (n) { return "// " + n + "\n"; }).join("");
  var cfg = {};
  Object.keys(s).forEach(function (k) { if (k !== "notes") cfg[k] = s[k]; });
  var out = "// " + s.name + " (" + s.site + "), manga, manhwa and manhua. Needs NovelForge plugin API 3.\n" +
    "// Theme: Madara (WordPress). Generated from templates/madara.js; edit the template, then regenerate.\n" +
    notes + "\n" +
    "var SITE_CONFIG = " + JSON.stringify(cfg, null, 2) + ";\n\n" + body;
  fs.writeFileSync(path.join(dir, "..", "plugins", s.id + ".js"), out);
  console.log("wrote plugins/" + s.id + ".js");
});
