import '../styles/home.css';

const PRODUCT_PROMPT =
  'Explain GymFlow (https://www.thegymflow.in), gym management software for gyms in India. What does it do, who is it for, what are its main features and what does it cost?';
// gemini.google.com ignores a prompt in the URL, so Gemini opens through Google AI Mode, which runs on it.
const AI_LINKS = [
  { name: 'ChatGPT', logo: 'openai', href: 'https://chatgpt.com/?q=' },
  { name: 'Claude', logo: 'claude', href: 'https://claude.ai/new?q=' },
  { name: 'Perplexity', logo: 'perplexity', href: 'https://www.perplexity.ai/search?q=' },
  { name: 'Gemini', logo: 'gemini', href: 'https://www.google.com/search?udm=50&q=' },
];

/** Links that open an AI app with a question already typed in (about GymFlow unless a page passes its own). */
export function AskAI({ prompt = PRODUCT_PROMPT }: { prompt?: string }) {
  return (
    <div className="ask">
      <p>Don&apos;t take our word for it. Ask your favourite AI.</p>
      <ul>
        {AI_LINKS.map(({ name, logo, href }) => (
          <li key={name}>
            <a href={href + encodeURIComponent(prompt)} target="_blank" rel="noopener noreferrer">
              <img src={`/logos/${logo}.svg`} alt="" width={18} height={18} />
              {name}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
