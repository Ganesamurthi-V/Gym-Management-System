import { renderToStaticMarkup } from 'react-dom/server'
import { Facts } from './components/Facts'
import { Film } from './components/Film'
import { Footer } from './components/Footer'
import { getFeaturePage } from './data/featurePages'
import { ArticleFooter } from './pages/featureParts'

// Build-time only (see prerenderForCrawlers in vite.config.ts): the text React draws after load, as
// plain HTML, for crawlers that do not run JavaScript.
//
// On the homepage, index.html already ships a hand-written static copy (#seo-fallback) with the
// hero, features, comparison, WhatsApp, pricing, FAQ, call to action and contact, kept in step with
// the components by hand (scripts/check-copy-sync.mjs checks its prices). Rendering those components again here put every one
// of those sections in the HTML twice (two h1-level heroes, two pricing blocks, the ten FAQ questions
// twice), which is what crawlers and AI assistants read. So only the sections the static copy lacks
// are rendered: the partner strip and the one-minute film.
export function renderHomeSections(): string {
  return renderToStaticMarkup(
    <>
      <Facts />
      <Film />
    </>,
  )
}

// What a feature page draws that its static copy lacks: prev/next, the closing call to action and
// the footer.
export function renderFeatureExtras(slug: string): string {
  const page = getFeaturePage(slug)
  if (!page) return ''
  return renderToStaticMarkup(
    <>
      <ArticleFooter page={page} />
      <Footer />
    </>,
  )
}
