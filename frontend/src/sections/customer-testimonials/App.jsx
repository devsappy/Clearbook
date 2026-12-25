"use client";

const pillars = [
  {brand:'01 · Double-Entry Books',id:'cursor',name:'Strict Accounting Core',role:'Verified Ledger Principle',quote:'Revenue is recognized strictly upon confirmed delivery—never inflated by placed or unshipped orders.',href:'/dashboard'},
  {brand:'02 · Courier Cashflow',id:'faire',name:'Automated COD Matching',role:'Settlement & Variance Engine',quote:'Every parcel fee, return deduction, and carrier settlement reconciles directly against your cash ledger.',href:'/dashboard?tab=settlements'},
  {brand:'03 · Global Operations',id:'ramp',name:'11-Currency Commerce Ready',role:'Versioned COGS & Rule 9',quote:'Run online stores, POS registers, and WhatsApp expense capture across USD, EUR, GBP, and BDT in one system.',href:'/signup'}
];
function PillarCard({item}) {
 return <a className={`card ${item.id}`} href={item.href} aria-label={`${item.name}: ${item.role}`}>
  <img className="portrait" src={`https://assets.21st.dev/42nd/studio/050bc1e9cb5512ed7e3a4d365ac29216e9040764f7b3c1322a5fc34ac332ad49/assets/${item.id}.webp`} alt={`${item.name} visual`}/>
  <span className="screen" aria-hidden="true"/><span className="multiply" aria-hidden="true"/><span className="legibility" aria-hidden="true"/>
  <div className="card-content">
   <span style={{fontSize:13,fontWeight:700,letterSpacing:'0.04em',textTransform:'uppercase',color:'#fff'}}>{item.brand}</span>
   <figure><blockquote>{item.quote}</blockquote><figcaption>{item.name} · {item.role}</figcaption></figure>
  </div>
 </a>;
}
export default function App(){return <div><section id="testimonials" aria-labelledby="testimonials-title">
 <div className="section-content"><h2 id="testimonials-title">Why businesses choose Clearbook.</h2><div className="cards">{pillars.map(item=><PillarCard key={item.id} item={item}/>)}</div></div>
 </section></div>}
