import '../styles/home.css';

const PARTNERS = [
  { kicker: 'Official', name: 'Meta Business Partner', logos: ['meta'] },
  { kicker: 'Official', name: 'Razorpay Tech Partner', logos: ['razorpay'] },
  { kicker: 'Listed in', name: 'ChatGPT & Claude Plugins', logos: ['openai', 'claude'] },
] as const;

/** A short strip of partner badges between the hero and the film; its own section, not part of the hero. */
export function Facts() {
  return (
    <section aria-labelledby="partners-title" className="facts">
      <div className="wrap">
        <h2 id="partners-title" className="facts__title">
          Built on platforms you already trust
        </h2>
        <ul className="facts__badges">
          {PARTNERS.map((p) => (
            <li key={p.name}>
              <span className="facts__logos">
                {p.logos.map((logo) => (
                  <img key={logo} src={`/logos/${logo}.svg`} alt="" width={18} height={18} />
                ))}
              </span>
              <span>
                <small>{p.kicker}</small>
                {p.name}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
