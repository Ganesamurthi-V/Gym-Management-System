// Fails the build when the prices in src/data/plans.ts drift from the SEO copy that restates them
// (index.html JSON-LD + no-JS fallback, public/llms.txt), because a stale price in structured data
// gets quoted by search and AI answers long after the page itself is fixed.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const errors = []

if (!fs.existsSync(path.join(root, 'src/data/plans.ts'))) {
  console.error('check-copy-sync: src/data/plans.ts missing')
  process.exit(1)
}
const prices = [...read('src/data/plans.ts').matchAll(/\bprice:\s*(\d+)/g)].map((m) => Number(m[1]))
if (prices.length < 2) {
  console.error(`check-copy-sync: expected 2 "price: <digits>" in src/data/plans.ts, found ${prices.length}`)
  process.exit(1)
}
const [monthly, yearly] = prices
const indian = (n) => String(n).replace(/(\d+?)(?=(\d\d)+(\d)(?!\d))/g, '$1,')
const variants = (n) => [String(n), indian(n), n.toLocaleString('en-IN')]

for (const file of ['index.html', 'public/llms.txt']) {
  const text = read(file)
  for (const [label, n] of [['monthly', monthly], ['yearly', yearly]]) {
    if (!variants(n).some((v) => text.includes(v))) errors.push(`${file}: ${label} price ${n} not found`)
  }
  for (const banned of ['20+ gyms', 'backed up regularly']) {
    if (text.includes(banned)) errors.push(`${file}: contains "${banned}"`)
  }
}

const html = read('index.html')
const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
const offerPrices = []
const walk = (o) => {
  if (!o || typeof o !== 'object') return
  if (o['@type'] === 'Offer' && o.price !== undefined) offerPrices.push(o.price)
  Object.values(o).forEach(walk)
}
ld.forEach((m) => walk(JSON.parse(m[1])))
if (!offerPrices.length) errors.push('index.html: no JSON-LD Offer price found')
// The SoftwareApplication carries one Offer per plan, so an Offer may be the monthly or the yearly
// price, but never anything else. Requiring a monthly one keeps the "from" price (the figure search
// results quote) from silently disappearing if the Offers are ever edited.
const addon = Number(read('src/data/plans.ts').match(/WHATSAPP_ADDON_PRICE\s*=\s*(\d+)/)?.[1])
offerPrices.forEach((p) => {
  if (![0, addon, monthly, yearly].includes(Number(p))) errors.push(`index.html: JSON-LD Offer price ${p} is none of free (0), the add-on ${addon}, monthly ${monthly} or yearly ${yearly}`)
})
if (offerPrices.length && !offerPrices.some((p) => Number(p) === monthly)) errors.push(`index.html: no JSON-LD Offer carries the monthly price ${monthly}`)

// The FAQ is written three times (the accordion, the FAQPage JSON-LD and the no-JavaScript
// copy). Question text drifting between them is what this guards.
const faqSrc = read('src/components/FAQ.tsx')
const faqQuestions = [...faqSrc.matchAll(/^\s*q:\s*(['"])(.+)\1,\s*$/gm)].map((m) => m[2].replace(/\'/g, "'"))
const decode = (str) => str.replace(/&#x27;/g, "'").replace(/&amp;/g, '&')
const ldFaq = []
const collect = (o) => {
  if (!o || typeof o !== 'object') return
  if (o['@type'] === 'Question') ldFaq.push(o.name)
  Object.values(o).forEach(collect)
}
ld.forEach((m) => collect(JSON.parse(m[1])))
const fallbackFaq = [...html.matchAll(/<h3>(.+?)<\/h3>/g)].map((m) => decode(m[1])).slice(-faqQuestions.length)
if (JSON.stringify(faqQuestions) !== JSON.stringify(ldFaq)) errors.push('FAQ.tsx questions differ from the FAQPage JSON-LD (text or order)')
if (JSON.stringify(faqQuestions) !== JSON.stringify(fallbackFaq)) errors.push('FAQ.tsx questions differ from the no-JavaScript FAQ in index.html (text or order)')

// FAQ answers must also match word for word, because the JSON-LD answer is what search results quote.
// Only plain-string answers are paired (the pricing answer is built from plans.ts, so it is skipped).
const ldAnswer = {}
const collectA = (o) => {
  if (!o || typeof o !== 'object') return
  if (o['@type'] === 'Question') ldAnswer[o.name] = o.acceptedAnswer?.text
  Object.values(o).forEach(collectA)
}
ld.forEach((m) => collectA(JSON.parse(m[1])))
const fallbackAnswer = {}
// Whitespace is collapsed: a formatter may re-wrap the paragraph over several lines without changing the words.
for (const m of html.matchAll(/<h3>(.+?)<\/h3>\s*<p>([\s\S]+?)<\/p>/g)) fallbackAnswer[decode(m[1])] = decode(m[2]).replace(/\s+/g, ' ').trim()
let pairedAnswers = 0
for (const m of faqSrc.matchAll(/q:\s*(['"])(.+?)\1,\s*a:\s*(['"])(.+?)\3,\s*\n/g)) {
  const [q, a] = [m[2], m[4]]
  pairedAnswers++
  if (ldAnswer[q] !== a) errors.push(`FAQ answer differs from the FAQPage JSON-LD: "${q}"`)
  if (fallbackAnswer[q] !== a) errors.push(`FAQ answer differs from the no-JavaScript FAQ: "${q}"`)
}
// If FAQ.tsx is reformatted so the pattern above stops matching, the loop compares nothing and the
// check would still print ok. Every question except the plans.ts-built pricing one must be paired.
if (pairedAnswers < faqQuestions.length - 1) errors.push(`FAQ answer check paired ${pairedAnswers} of ${faqQuestions.length - 1} plain-string answers: the pattern no longer matches FAQ.tsx`)

// Homepage section headings: the no-JavaScript copy and the rendered component must say the same thing.
// The rendered text is read from the <h2 id="<title>"> block in each component (ShinyText text="..." and
// {'...'} literals kept, tags dropped). The no-JS h2 is matched by its id.
const flat = (block) =>
  block
    .replace(/<ShinyText text="([^"]*)"[^>]*\/>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/\{\s*(['"])([\s\S]*?)\1\s*\}/g, '$2')
    .replace(/&rsquo;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
const HEADINGS = [
  ['Features', 'features-title', 'features'],
  ['Problems', 'problems-title', 'problems'],
  ['WhatsAppSection', 'whatsapp-title', 'whatsapp'],
  ['Pricing', 'pricing-title', 'pricing'],
  ['FAQ', 'faq-title', 'faq'],
  ['CTA', 'cta-title', 'cta'],
]
for (const [component, titleId, fallbackId] of HEADINGS) {
  const block = read(`src/components/${component}.tsx`).match(new RegExp(`<h2\\s+id="${titleId}"[\\s\\S]*?</h2>`))
  const fb = html.match(new RegExp(`<h2 id="${fallbackId}">(.+?)</h2>`))
  if (!block || !fb) { errors.push(`h2 check: cannot find ${component} (${titleId}) or index.html #${fallbackId}`); continue }
  if (flat(block[0]) !== decode(fb[1])) errors.push(`h2 differs for ${component}: rendered "${flat(block[0])}" vs no-JS "${decode(fb[1])}"`)
}

// The comparison table is written twice: the ROWS in Problems.tsx and the no-JS table in index.html (the only
// copy crawlers read, since the build no longer prerenders this section). Each row's task, register side and
// GymFlow side must match, in order. hl('...') highlights are compared as their plain text.
{
  const src = read('src/components/Problems.tsx')
  const plain = (v) => v.trim().replace(/^<>|<\/>$/g, '').replace(/\{hl\((['"])(.*?)\1\)\}/g, '$2').replace(/^(['"])([\s\S]*)\1$/, '$2').replace(/\s+/g, ' ').trim()
  const rendered = [...src.matchAll(/job:\s*(['"])(.+?)\1,[\s\S]*?before:\s*(['"])(.+?)\3,\s*fix:\s*([\s\S]+?),\s*\n\s*\}/g)]
    .map((m) => [m[2], m[4], plain(m[5])].join(' | '))
  const table = html.match(/<table class="seo-cmp">([\s\S]*?)<\/table>/)
  const fallback = table
    ? [...table[1].matchAll(/<th scope="row">(.+?)<\/th>\s*<td[^>]*>(.+?)<\/td>\s*<td[^>]*>(.+?)<\/td>/g)].map((m) => [m[1], m[2], m[3]].map(decode).join(' | '))
    : []
  if (!rendered.length) errors.push('comparison check: cannot read ROWS in Problems.tsx')
  else if (!table) errors.push('comparison check: index.html has no <table class="seo-cmp"> under #problems')
  else if (JSON.stringify(rendered) !== JSON.stringify(fallback)) errors.push(`comparison rows differ between Problems.tsx and the no-JS table in index.html:\n   rendered ${JSON.stringify(rendered)}\n   no-JS    ${JSON.stringify(fallback)}`)
}

// The hero's H1 is the one headline every crawler should read: the no-JS h1 must be the text Hero.tsx renders.
{
  const hero = read('src/components/Hero.tsx').match(/<h1[\s\S]*?<\/h1>/)
  const fbH1 = html.match(/<h1>(.+?)<\/h1>/)
  if (!hero || !fbH1) errors.push('h1 check: cannot find the h1 in Hero.tsx or index.html')
  else if (flat(hero[0]) !== decode(fbH1[1])) errors.push(`h1 differs: rendered "${flat(hero[0])}" vs no-JS "${decode(fbH1[1])}"`)
}

// The feature pages' shared head (src/feature-head.html) restates index.html's inline scripts, and the
// CSP in public/_headers is written around them. They must stay the same code; indentation and line
// breaks differ between the two files (each is formatted on its own), so whitespace is ignored.
const noSpace = (str) => str.replace(/\s+/g, '')
const featureHead = noSpace(read('src/feature-head.html'))
for (const m of html.matchAll(/<script>[\s\S]*?<\/script>/g)) {
  if (!featureHead.includes(noSpace(m[0]))) errors.push('src/feature-head.html is missing an inline script from index.html (copy it over unchanged)')
}

if (errors.length) {
  console.error('check-copy-sync failed:\n - ' + errors.join('\n - '))
  process.exit(1)
}
console.log(`check-copy-sync ok (prices ${monthly} / ${yearly})`)
