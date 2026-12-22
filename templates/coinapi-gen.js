// Rebuilds plugins/<id>.js for every site in templates/coinapi-sites.json from templates/coinapi.js.
// Run from the repository root: node templates/coinapi-gen.js [id ...]
var fs = require("fs");
var path = require("path");
var dir = __dirname;
var template = fs.readFileSync(path.join(dir, "coinapi.js"), "utf8");
var sites = JSON.parse(fs.readFileSync(path.join(dir, "coinapi-sites.json"), "utf8"));
var only = process.argv.slice(2);
var re = /\/\/ SITE_CONFIG_BEGIN[\s\S]*?\/\/ SITE_CONFIG_END/;
if (!re.test(template)) throw new Error("template has no SITE_CONFIG block");

sites.forEach(function (cfg) {
  if (only.length && only.indexOf(cfg.id) < 0) return;
  var lines = Object.keys(cfg).map(function (k) { return "  " + k + ": " + JSON.stringify(cfg[k]); });
  var block = "// SITE_CONFIG_BEGIN\nvar SITE_CONFIG = {\n" + lines.join(",\n") + "\n};\n// SITE_CONFIG_END";
  var body = template.replace(re, function () { return block; });
  var header = "// " + cfg.name + " (" + cfg.site + "), via its public JSON API (" + cfg.api + ").\n" +
    "// Generated from templates/coinapi.js; edit the template, then regenerate\n" +
    "// (node templates/coinapi-gen.js). Per-site settings are the SITE_CONFIG block below.\n";
  fs.writeFileSync(path.join(dir, "..", "plugins", cfg.id + ".js"), header + body);
  console.log("wrote plugins/" + cfg.id + ".js");
});
