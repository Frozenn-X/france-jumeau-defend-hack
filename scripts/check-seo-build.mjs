import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { editorialPaths } from './editorial-pages.mjs';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const site = 'https://francejumeau.trauchessec.fr/';
const title = "Carte de l’électricité en France en temps réel | FranceJumeau";
const description = "Explorez la production, la consommation, le mix électrique et le CO₂ par région. Carte interactive fondée sur les données RTE, avec date et sources.";
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const guide = readFileSync(join(dist, 'comprendre-electricite-en-france.html'), 'utf8');
const guideUrl = `${site}comprendre-electricite-en-france.html`;
const robots = readFileSync(join(dist, 'robots.txt'), 'utf8');
const sitemap = readFileSync(join(dist, 'sitemap.xml'), 'utf8');

const has = (value, label) => assert.ok(html.includes(value), `${label} absent du build`);
has('<html lang="fr">', 'langue française');
has('<meta name="google-site-verification" content="N3Jg5_-47MMtQ_dGXPAjmDY3y5MxZHGIGBJN7mG7bkE"', 'validation Search Console');
has(`<title>${title}</title>`, 'titre');
has(`<meta name="description" content="${description}"`, 'description');
has(`<link rel="canonical" href="${site}"`, 'URL canonique');
has(`<meta property="og:title" content="${title}"`, 'titre Open Graph');
has(`<meta property="og:description" content="${description}"`, 'description Open Graph');
has(`<meta property="og:url" content="${site}"`, 'URL Open Graph');
has(`<meta property="og:image" content="${site}social-preview.jpg"`, 'image Open Graph');
has("<h1>Carte de l’électricité en France</h1>", 'texte HTML initial');
has('Les scénarios simulés ne sont pas des mesures du réseau', 'limite des scénarios dans le HTML initial');
has('"name":"FranceJumeau"', 'nom du site dans les données structurées');
has('<a href="/comprendre-electricite-en-france.html">', 'lien HTML vers le guide');
assert.ok(guide.includes('<html lang="fr">'), 'langue française absente du guide');
assert.ok(guide.includes('FranceJumeau</title>'), 'nom du site absent du titre du guide');
assert.ok(guide.includes('<h1>Comprendre le parcours de l\'électricité en France</h1>'), 'titre éditorial absent du guide');
assert.ok(guide.includes(`<link rel="canonical" href="${guideUrl}"`), 'URL canonique du guide absente');
assert.ok(guide.includes('<a class="action" href="/">'), 'retour vers la carte absent du guide');
assert.ok(guide.includes('id="sources"'), 'sources et limites absentes du guide');
assert.match(robots, /^User-agent: \*\r?\nAllow: \/\r?\n/m);
assert.ok(robots.includes(`Sitemap: ${site}sitemap.xml`), 'sitemap absent de robots.txt');
assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
assert.ok(sitemap.includes(`<loc>${site}</loc>`), 'URL canonique absente du sitemap');
assert.ok(sitemap.includes(`<loc>${guideUrl}</loc>`), 'guide absent du sitemap');
const expectedSitemap = [site, guideUrl, ...editorialPaths.map(path => site + path.slice(1))];
const sitemapUrls = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
assert.deepEqual([...sitemapUrls].sort(), [...expectedSitemap].sort(), 'le sitemap doit déclarer toutes les pages et uniquement elles');
// Authored simulator guides must be reproducible from the actual checked-in model.
execFileSync(process.execPath, [fileURLToPath(new URL('./simulator-pages.mjs', import.meta.url)), '--check'], { stdio: 'inherit' });
const simulatorPaths = editorialPaths.filter(path => path.startsWith('/simulateur-'));
assert.equal(simulatorPaths.length, 4);
for (const path of simulatorPaths) {
  assert.ok(html.includes('href="' + path + '"'), 'simulateur accessible depuis l’accueil HTML : ' + path);
  assert.ok(guide.includes('href="' + path + '"'), 'simulateur accessible depuis le guide : ' + path);
  const generated = readFileSync(join(dist, path.slice(1)), 'utf8');
  const source = readFileSync(fileURLToPath(new URL('../public' + path, import.meta.url)), 'utf8');
  assert.equal(generated, source, 'document statique copié sans transformation');
  assert.ok(generated.includes('Exemple reproductible : 24 heures simulées'));
  assert.ok(generated.includes('Simulation, observation et prévision : ne pas les confondre'));
  assert.ok(generated.includes('MWh') && generated.includes('MW'));
  assert.ok(generated.includes('id="sources"'));
  assert.ok(generated.includes('href="https://odre.opendatasoft.com/explore/dataset/eco2mix-national-tr/"'));
  assert.ok(!/<script\b/i.test(generated), 'pas de JS nécessaire à l’article');
  for (const related of simulatorPaths.filter(other => other !== path)) assert.ok(generated.includes('href="' + related + '"'));
}
const lastmodUrls = [...sitemap.matchAll(/<loc>(.*?)<\/loc>\s*<lastmod>(.*?)<\/lastmod>/g)].map(match => [match[1], match[2]]);
assert.deepEqual(lastmodUrls.map(([url]) => url).sort(), [site, guideUrl, ...simulatorPaths.map(path => site + path.slice(1))].sort());
assert.ok(lastmodUrls.every(([,date]) => date === '2026-12-31'), 'lastmod réservé aux documents réellement modifiés dans ce lot');
const uniqueDescriptions = new Set();
const uniqueTitles = new Set();
for (const path of editorialPaths) {
  const page = readFileSync(join(dist, path.slice(1)), 'utf8');
  assert.match(page, /<html lang="fr">/);
  const title = page.match(/<title>(.*?)<\/title>/)?.[1];
  const description = page.match(/<meta name="description" content="([^"]+)"/)?.[1];
  assert.ok(title && description && !uniqueTitles.has(title) && !uniqueDescriptions.has(description), 'métadonnées distinctes attendues : ' + path);
  uniqueTitles.add(title);
  uniqueDescriptions.add(description);
  assert.equal((page.match(/<h1(?:\s[^>]*)?>/g) ?? []).length, 1, 'H1 unique : ' + path);
  assert.ok(page.includes('<link rel="canonical" href="' + site + path.slice(1) + '"'), 'canonical : ' + path);
  assert.ok(page.includes('<meta property="og:url" content="' + site + path.slice(1) + '"'), 'Open Graph : ' + path);
  assert.ok(page.includes('href="/"') && page.includes('href="/comprendre-electricite-en-france.html"'), 'maillage retour : ' + path);
  assert.ok(guide.includes('href="' + path + '"'), 'dossier accessible depuis le guide : ' + path);
  assert.ok(page.includes('id="sources"') && page.includes('href="https://'), 'sources : ' + path);
  assert.ok(!/<meta[^>]+(?:name="robots"[^>]+content="[^"]*noindex|content="noindex")/i.test(page), 'dossier indexable : ' + path);
  const content = page.split('<article>')[1]?.split('</article>')[0]?.replace(/<[^>]*>/g, ' ').trim() ?? '';
  assert.ok(content.split(/\s+/).length > 200, 'dossier substantiel : ' + path);
}
assert.ok(statSync(join(dist, 'editorial.css')).size > 0, 'style des dossiers absent');

const assets = readdirSync(join(dist, 'assets'));
const script = html.match(/src="\/(assets\/index-[^"]+\.js)"/)?.[1];
assert.ok(script, 'bundle JavaScript non référencé dans index.html');
const entry = readFileSync(join(dist, script));
assert.ok(entry.length > 0, 'bundle JavaScript absent');
// A performance regression must not silently fold MapLibre/panels into the initial entry.
assert.ok(entry.length < 750_000, 'bundle initial au-dessus du budget 750 ko');
assert.ok(gzipSync(entry).length < 260_000, 'bundle initial gzip au-dessus du budget 260 ko');
assert.ok(assets.some(name => /^EnergyMapLayer-.*\.js$/.test(name)), 'chunk carte avancée absent');
assert.ok(assets.some(name => /^WeatherCorrelation-.*\.js$/.test(name)), 'chunk météo expert absent');
assert.ok(!/rel="modulepreload"[^>]+(?:EnergyMapLayer|WeatherCorrelation|DiscoveryDashboard)-/.test(html), 'chunk différé préchargé au démarrage');
const notFound = readFileSync(join(dist, '404.html'), 'utf8');
assert.ok(notFound.includes('content="noindex"') && notFound.includes('href="/"'), 'page 404 non valide');
assert.ok(assets.some((name) => /^index-.*\.css$/.test(name)), 'feuille CSS absente');
assert.ok(assets.some((name) => /^maplibre-gl-worker-.*\.js$/.test(name)), 'worker MapLibre absent');
const image = readFileSync(join(dist, 'social-preview.jpg'));
assert.ok(image.length > 1024 && image[0] === 0xff && image[1] === 0xd8, 'image sociale JPEG invalide');
assert.ok(statSync(join(dist, 'favicon.svg')).size > 0, 'favicon SVG absent');

console.log('SEO du build vérifié : titre, métadonnées, HTML, sitemap, robots et ressources.');
