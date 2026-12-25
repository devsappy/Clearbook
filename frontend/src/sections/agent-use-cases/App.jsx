"use client";

const cards = [
  {title: 'Track SKU margins live', icon: 'mailbox', color: '#097fe8', href: '/dashboard?tab=reports'},
  {title: 'Capture WhatsApp receipts', icon: 'rock', color: '#ffb110', href: '/dashboard?tab=whatsapp'},
  {title: 'Flag COD short payouts', icon: 'sign', color: '#f64932', href: '/dashboard?tab=attention'},
  {title: 'Close monthly P&L reports', icon: 'apple', color: '#1aae39', href: '/dashboard'},
  {title: 'Run POS across 11 currencies', icon: 'light_bulb', color: '#1313ba', href: '/dashboard?tab=pos', worker: true},
];

export default function App() {
  return <div id="workflows">
    <section className="agent-use-cases" aria-labelledby="use-cases-heading">
      <h2 id="use-cases-heading">See what Clearbook automates</h2>
      <div className="cards">
        {cards.map(card => <article className="card" key={card.icon}>
          <a className="card-link" href={card.href} aria-label={card.title} />
          <div className="icon">
            <span className="icon-circle" style={{backgroundColor: card.color}}><img src={`https://assets.21st.dev/42nd/studio/e3144248212cdcbac4d79b6a03d96f2f51fd38c967d1d5a9921dc0f88627c653/assets/${card.icon}.png`} alt="" width="40" height="40" /></span>
            {card.worker && <img className="worker" src="https://assets.21st.dev/42nd/studio/e3144248212cdcbac4d79b6a03d96f2f51fd38c967d1d5a9921dc0f88627c653/assets/worker.png" alt="" width="24" height="24" />}
          </div>
          <h3>{card.title}<span className="arrow" aria-hidden="true">→</span></h3>
        </article>)}
      </div>
    </section>
  </div>;
}
