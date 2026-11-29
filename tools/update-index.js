// Fills sha256 (of the exact bytes of each plugin file), nsfw and api in
// index.json. Idempotent. Run from the repository root: node tools/update-index.js
// Existing nsfw/api values are kept; new entries get nsfw=false, api=1.
const fs = require("fs"), crypto = require("crypto");
const index = JSON.parse(fs.readFileSync("index.json", "utf8"));
for (const e of index) {
  const sha256 = crypto.createHash("sha256").update(fs.readFileSync(e.url)).digest("hex");
  Object.assign(e, { sha256, nsfw: e.nsfw ?? false, api: e.api ?? 1 });
}
fs.writeFileSync("index.json", JSON.stringify(index, null, 2) + "\n");
