"use client";

import stats from './stats.json';

export default function App() {
  return <div>
    <section className="statistics" aria-label="Clearbook accounting guarantees">
      <div className="marquee">
        <div className="row">
          <div className="placeholder" aria-hidden="true">{stats.map((stat,i)=><Stat key={i} stat={stat}/>)}</div>
          <div className="track">{[...stats,...stats].map((stat,i)=><Stat key={i} stat={stat} duplicate={i>=stats.length}/>)}</div>
        </div>
      </div>
    </section>
  </div>;
}
function Stat({stat,duplicate=false}) {
  return <p className="stat" aria-hidden={duplicate || undefined} tabIndex={duplicate ? -1 : undefined}>
    <span className="icon" aria-hidden="true"><svg viewBox="0 0 20 20"><path d={stat.path} fill="currentColor"/></svg></span>{stat.text}
  </p>;
}
