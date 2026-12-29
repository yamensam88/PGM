/**
 * Assemble public/dispatch/optimisation/outil.html a partir des sources de ce dossier.
 *   node scripts/outil-tournee/construire.cjs
 * A relancer apres toute modification de template.html, app.js ou core.js.
 */
const fs = require("fs"), path = require("path");
const ici = (f) => fs.readFileSync(path.join(__dirname, f), "utf8");
const racine = path.join(__dirname, "..", "..");
const sansCarte = (s) => s.replace(/\/\/# sourceMappingURL.*/g, "");
const pieces = {
  LEAFLET_CSS: ici("leaflet-1.9.4.css"),
  LEAFLET_JS: sansCarte(ici("leaflet-1.9.4.js")),
  ZXING_JS: sansCarte(fs.readFileSync(path.join(racine, "public/vendor/zxing-0.21.3.min.js"), "utf8")),
  CORE_JS: ici("core.js"),
  DEMO_JS: ici("demo.js"),
  APP_JS: ici("app.js"),
};
let page = ici("template.html");
for (const [k, v] of Object.entries(pieces)) {
  if (!page.includes(`/*${k}*/`)) throw new Error("Repere absent : " + k);
  page = page.replace(`/*${k}*/`, () => v.replace(/<\/script/g, "<\\/script"));
}
const sortie = path.join(racine, "public/dispatch/optimisation/outil.html");
fs.writeFileSync(process.argv[2] || sortie, page);
console.log("outil.html :", page.length, "caracteres");
