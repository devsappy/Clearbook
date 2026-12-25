"use client";

const destination = '/dashboard?tab=settlements';

export default function App() {
  return <div id="automation" className="section-stage">
    <article className="automation-card" aria-labelledby="automation-title">
      <div className="card-inner">
        <a className="card-link" href={destination} aria-label="Open courier settlement automation">&nbsp;</a>
        <header className="card-header">
          <div className="eyebrow">Automate reconciliation</div>
          <div className="title-wrapper">
            <h2 id="automation-title">Keep books balanced 24/7 across couriers.</h2>
            <span className="arrow" aria-hidden="true">→</span>
          </div>
        </header>
        <div className="card-media" aria-hidden="true">
          <picture className="media-layer front"><img src="https://assets.21st.dev/42nd/studio/40ce2072c6a27a1626e636e2533d54cb5b9afd67df2bbc9cc796354bb40a19c9/assets/agent.webp" alt="" /></picture>
          <picture className="media-layer back"><img src="https://assets.21st.dev/42nd/studio/40ce2072c6a27a1626e636e2533d54cb5b9afd67df2bbc9cc796354bb40a19c9/assets/tasks.webp" alt="" /></picture>
        </div>
      </div>
    </article>
  </div>;
}
