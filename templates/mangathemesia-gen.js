// Rebuilds plugins/<id>.js for every site in templates/mangathemesia-sites.json from
// templates/mangathemesia.js. Run from the repository root: node templates/mangathemesia-gen.js [id ...]
var fs = require("fs");
var path = require("path");
var dir = __dirname;
var template = fs.readFileSync(path.join(dir, "mangathemesia.js"), "utf8");
var sites = JSON.parse(fs.readFileSync(path.join(dir, "mangathemesia-sites.json"), "utf8"));
var only = process.argv.slice(2);
var re = /\/\/ SITE_CONFIG_BEGIN[\s\S]*?\/\/ SITE_CONFIG_END/;
if (!re.test(template)) throw new Error("template has no SITE_CONFIG block");

sites.forEach(function (cfg) {
  if (only.length && only.indexOf(cfg.id) < 0) return;
  var lines = Object.keys(cfg).map(function (k) { return "  " + k + ": " + JSON.stringify(cfg[k]); });
  var block = "// SITE_CONFIG_BEGIN\nvar SITE_CONFIG = {\n" + lines.join(",\n") + "\n};\n// SITE_CONFIG_END";
  var body = template.replace(re, function () { return block; });
  var header = "// " + cfg.name + " (" + cfg.site + "), MangaThemesia theme.\n" +
    "// Generated from templates/mangathemesia.js; edit the template, then regenerate\n" +
    "// (node templates/mangathemesia-gen.js). Per-site settings are the SITE_CONFIG block below.\n";
  fs.writeFileSync(path.join(dir, "..", "plugins", cfg.id + ".js"), header + body);
  console.log("wrote plugins/" + cfg.id + ".js");
});
