"use client";

const cards = [
  { kind: 'capture', caption: 'Double-entry ledger', title: 'Every order and expense balanced to the cent.', href: '/dashboard', images: [0, 1, 2] },
  { kind: 'find', caption: 'Source-cited AI analyst', title: 'Ask your financials anything—with proof.', href: '/dashboard?tab=ai_assistant', images: [3, 4, 5] },
];

function KnowledgeCard({ card }) {
  return <article className={`knowledge-card ${card.kind}`}>
    <a className="card-link" href={card.href} aria-label={`Open ${card.caption}`} />
    <div className="card-inner">
      <header>
        <div className="caption">{card.caption}</div>
        <div className="title-row"><h3>{card.title}</h3><span className="arrow" aria-hidden="true">→</span></div>
      </header>
      <div className="card-media" aria-hidden="true">
        <div className="background-picture"><img src={`https://assets.21st.dev/42nd/studio/4817baea5c0bd96141f3086c7db744e34907f127eaa629a1f17a187fda5fe94e/assets/media-${card.images[0]}.webp`} alt="" /></div>
        <img className="illustration-layer" src={`https://assets.21st.dev/42nd/studio/4817baea5c0bd96141f3086c7db744e34907f127eaa629a1f17a187fda5fe94e/assets/media-${card.images[1]}.webp`} alt="" />
        <img className="strip-layer" src={`https://assets.21st.dev/42nd/studio/4817baea5c0bd96141f3086c7db744e34907f127eaa629a1f17a187fda5fe94e/assets/media-${card.images[2]}.webp`} alt="" />
      </div>
    </div>
  </article>;
}

export default function App() {
  return <div id="capabilities"><section className="knowledge-section" aria-labelledby="section-title">
    <div className="section-content">
      <h2 id="section-title" className="section-heading">Books that update while your store runs.</h2>
      <div className="card-grid">{cards.map(card => <KnowledgeCard key={card.kind} card={card} />)}</div>
    </div>
  </section></div>;
}
