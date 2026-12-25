"use client";

import React, { useRef, useState } from 'react';

const maxUnits = [40000, 60000, 80000, 100000];
const maxPrices = [70, 105, 135, 165];
const maxYear = [28, 42, 54, 66];
const maxOld = [94, 140, 180, 220];

const bizUnits = [20000, 40000, 80000, 160000, 240000, 400000, 500000, 750000, 1000000, 1500000];
const bizPrices = [50, 100, 200, 400, 576, 920, 1100, 1575, 2000, 2850];

function Icon({ type = 'check' }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {type === 'check' ? (
        <path d="m5 12 4 4L20 6" />
      ) : type === 'arrow' ? (
        <path d="M5 12h14m-7-7 7 7-7 7" />
      ) : type === 'out' ? (
        <path d="M7 17 17 7M7 7h10v10" />
      ) : (
        <>
          <path d="m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5Z" />
          <path d="M20 2v4m-2-2h4" />
        </>
      )}
    </svg>
  );
}

function Roll({ value, money = false }) {
  const str =
    typeof value === 'number'
      ? value.toLocaleString('en-US', {
          maximumFractionDigits: 2,
          minimumFractionDigits: money && !Number.isInteger(value) ? 2 : 0,
        })
      : String(value);

  return (
    <span className="roll" aria-label={str}>
      {[...str].map((c, i) =>
        /\d/.test(c) ? (
          <span className="digit" aria-hidden="true" key={str.length - i}>
            <span className="digit-sizer">{c}</span>
            <span className="digit-strip" style={{ transform: `translateY(-${Number(c) * 10}%)` }}>
              {Array.from({ length: 10 }, (_, n) => (
                <span key={n}>{n}</span>
              ))}
            </span>
          </span>
        ) : (
          <span aria-hidden="true" key={`s${i}`}>
            {c}
          </span>
        )
      )}
    </span>
  );
}

function Slider({ business = false, value, onChange }) {
  const labels = business
    ? ['20k', '40k', '80k', '160k', '240k', '400k', '500k', '750k', '1M', '1.5M']
    : ['40k', '60k', '80k', '100k'];
  const track = useRef(null);
  const [drag, setDrag] = useState(false);
  const n = labels.length;

  function update(e) {
    if (!track.current) return;
    const r = track.current.getBoundingClientRect();
    onChange(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))));
  }

  return (
    <div className={'slider ' + (drag ? 'dragging' : '')}>
      <div className="ticks">
        {labels.map((l, i) => (
          <button
            type="button"
            key={l}
            className={(value === i ? 'chosen ' : '') + (business && ![0, 5, 9, value].includes(i) ? 'invisible' : '')}
            onClick={() => onChange(i)}
          >
            {l}
          </button>
        ))}
      </div>
      <div
        className="track"
        ref={track}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDrag(true);
          update(e);
        }}
        onPointerMove={(e) => {
          if (drag) update(e);
        }}
        onPointerUp={() => setDrag(false)}
        onPointerCancel={() => setDrag(false)}
      >
        <div className="fill" style={{ width: `${(value / (n - 1)) * 100}%` }} />
        <span
          className="thumb"
          role="slider"
          aria-label={business ? 'Business monthly orders' : 'Max monthly orders'}
          aria-valuemin={1}
          aria-valuemax={n}
          aria-valuenow={value + 1}
          aria-valuetext={labels[value]}
          tabIndex={0}
          style={{ left: `calc(14px + (100% - 28px) * ${value / (n - 1)})` }}
          onKeyDown={(e) => {
            let v = value;
            if (['ArrowRight', 'ArrowUp'].includes(e.key)) v++;
            else if (['ArrowLeft', 'ArrowDown'].includes(e.key)) v--;
            else if (e.key === 'Home') v = 0;
            else if (e.key === 'End') v = n - 1;
            else return;
            e.preventDefault();
            onChange(Math.max(0, Math.min(n - 1, v)));
          }}
        />
      </div>
    </div>
  );
}

const descriptions = {
  Free: 'Get free daily entries to test Clearbook core books.',
  Basic: 'Access our essential accounting features',
  Pro: 'Advanced automation and cited AI store insights',
  Max: 'Full access with higher discounts on order packs',
  Business: 'Secure and collaborative workspace for growing teams',
  Enterprise: 'Enterprise-grade security with dedicated support and admin features',
};

const features = {
  Free: ['Double-entry core', 'No credit card required', 'Real-time order pipeline', 'Single store & currency'],
  Basic: [
    'All courier sync integrations',
    'POS retail register',
    '11 universal currencies',
    'Automated COGS tracking',
    'Ledger exports up to 50k rows',
    'Commercial license',
  ],
  Pro: ['Cited AI financial assistant', 'WhatsApp expense bot', 'Bulk discounts on order volume packs'],
  Max: [
    'Unlimited SKU & stock tracking',
    'Bulk discounts on order volume packs',
    'Unlimited webhook syncs',
    'Priority reconciliation & alerts',
  ],
  Business: [
    'Double-entry core',
    'Up to 50 seats included',
    'Business Terms of Service',
    'Share private reports across teams',
    'Custom user roles and permissions',
    'Fine-grained controls for ledger access',
    'Unlimited webhook syncs',
    'Unlimited SKU & stock tracking',
    'SOC 2',
  ],
  Enterprise: [
    'Double-entry core',
    'Unlimited webhook syncs',
    'Custom Terms of Service',
    'Priority support with SLA',
    'Per-store spend & draw limits',
    'SOC 2',
    'Dedicated onboarding channel',
    'Custom order volume packages',
    'Audit logs',
  ],
};

const previous = { Basic: 'Free', Pro: 'Basic', Max: 'Pro', Business: 'Max', Enterprise: 'Business' };

function Plan({ name, yearly, tier, onTier }) {
  const pro = name === 'Pro';
  const business = name === 'Business';
  const enterprise = name === 'Enterprise';
  const team = business || enterprise;

  const units =
    name === 'Free'
      ? 100
      : name === 'Basic'
        ? 5000
        : pro
          ? 20000
          : business
            ? bizUnits[tier]
            : maxUnits[tier];

  const price =
    name === 'Free'
      ? 0
      : name === 'Basic'
        ? yearly
          ? 5.25
          : 9
        : pro
          ? yearly
            ? 21
            : 35
          : business
            ? yearly
              ? bizPrices[tier] * 0.48
              : bizPrices[tier]
            : yearly
              ? maxYear[tier]
              : maxPrices[tier];

  const old =
    name === 'Basic' && yearly ? 9 : pro ? 42 : name === 'Max' ? maxOld[tier] : null;
  const discount = name === 'Basic' ? 40 : pro ? (yearly ? 50 : 17) : yearly ? 70 : 25;

  const href =
    name === 'Free'
      ? '/signup?plan=free'
      : enterprise
        ? '/signup?plan=enterprise'
        : `/signup?plan=${business ? 'business' : name.toLowerCase()}&period=${yearly ? 'yearly' : 'monthly'}${tier != null ? '&level=' + (tier + 1) : ''}`;

  const action = (
    <a className={'action ' + (pro ? 'blue ' : '') + (enterprise ? 'white' : '')} href={href}>
      {name === 'Free' ? 'Start for Free' : enterprise ? 'Contact sales' : business ? 'Try Business' : 'Get ' + name}
      <Icon type="arrow" />
    </a>
  );

  return (
    <article className={'plan ' + (pro ? 'featured ' : '') + (team ? 'team-plan ' : '') + (enterprise ? 'enterprise' : '')}>
      {pro && <div className="blue-aura" />}
      {!team && (
        <div className="popular">
          {pro && (
            <>
              <svg width="12" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 2c1 5 7 7 7 13a7 7 0 0 1-14 0c0-2 1-4 3-6 0 4 3 4 3 1 0-2 0-5 1-8Z" />
              </svg>
              Most popular
            </>
          )}
        </div>
      )}
      <div className={'plan-card ' + (pro ? 'is-featured ' : '') + (enterprise ? 'is-contact' : '')}>
        {enterprise && (
          <img
            className="enterprise-bg"
            src="https://assets.21st.dev/42nd/studio/b94f91359628b8b408f34cfb22c9e277a29f0f439739cddeab096a92cb20d57d/assets/enterprise.webp"
            alt=""
          />
        )}
        <div className={team ? 'card-heading' : 'card-heading single'}>
          <h3>{name}</h3>
          <p>{descriptions[name]}</p>
        </div>
        {!enterprise && (
          <div className={business ? 'units-panel' : 'units'}>
            <div className="unit-text">
              <Roll value={units} /> <small className={name === 'Free' ? 'free-units' : ''}>orders</small>{' '}
              <span className="muted">/ {name === 'Free' ? 'day' : 'month'}</span>
            </div>
            {(business || name === 'Max') && <Slider business={business} value={tier} onChange={onTier} />}
          </div>
        )}
        <div className={'card-bottom ' + (team ? 'team-bottom' : '')}>
          <div className="price">
            {enterprise ? (
              <span>Custom pricing</span>
            ) : (
              <>
                {old && <s>${old}</s>}
                <span className="amount">
                  $<Roll value={price} money />
                  <small className={name === 'Free' ? 'free-suffix' : ''}>/month</small>
                </span>
                {old && <span className="discount">{discount}% off</span>}
              </>
            )}
          </div>
          {team && action}
        </div>
      </div>
      {!team && <div className="action-wrap">{action}</div>}
      <div className="features">
        {previous[name] && (
          <div className="feature-heading">
            <Icon type="spark" />
            <span>Everything in {previous[name]} plus:</span>
          </div>
        )}
        <ul>
          {features[name].map((f) => {
            const url =
              f === 'Double-entry core' || f === 'All courier sync integrations'
                ? '#capabilities'
                : f === 'Cited AI financial assistant'
                  ? '/dashboard?tab=ai_assistant'
                  : null;
            return (
              <li key={f}>
                <Icon />
                {url ? (
                  <a href={url}>
                    {f}
                    <Icon type="out" />
                  </a>
                ) : (
                  <span>{f}</span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </article>
  );
}

export default function App() {
  const [yearly, setYearly] = useState(false);
  const [max, setMax] = useState(1);
  const [biz, setBiz] = useState(2);

  return (
    <section id="pricing" className="pricing-section" aria-labelledby="subscription-plans-title">
      <h2 id="subscription-plans-title">
        {['Trusted by 12,000+ online stores', 'In 11+ global currencies.', "We've got a plan for everybody..."].map(
          (line, i) => (
            <span key={line}>
              {line.split(' ').map((word, w) => (
                <React.Fragment key={w}>
                  <span className="word">
                    {[...word].map((c, j) => (
                      <span
                        className="letter"
                        key={j}
                        style={{
                          animationDelay: `${i * 0.12 + (line.split(' ').slice(0, w).join(' ').length + j) * 0.012}s`,
                        }}
                      >
                        {c}
                      </span>
                    ))}
                  </span>
                  {w < line.split(' ').length - 1 ? ' ' : ''}
                </React.Fragment>
              ))}
            </span>
          )
        )}
      </h2>

      <div className="billing">
        <div className="plan-toggle" role="tablist" aria-label="Billing period">
          <div className={'toggle-pill ' + (yearly ? 'yearly' : '')} />
          <button type="button" role="tab" aria-selected={!yearly} onClick={() => setYearly(false)}>
            Monthly
          </button>
          <button type="button" role="tab" aria-selected={yearly} onClick={() => setYearly(true)}>
            Yearly <span className="year-badge">-50% off</span>
          </button>
        </div>
      </div>

      <div className="individual-plans">
        {['Free', 'Basic', 'Pro', 'Max'].map((name) => (
          <Plan key={name} name={name} yearly={yearly} tier={name === 'Max' ? max : undefined} onTier={setMax} />
        ))}
      </div>

      <div className="team-plans">
        <div className="team-intro">
          <h3>For Teams and Enterprises</h3>
          <p>Workplace management, collaboration, and enterprise customizations</p>
        </div>
        <Plan name="Business" yearly={yearly} tier={biz} onTier={setBiz} />
        <Plan name="Enterprise" yearly={yearly} tier={undefined} onTier={undefined} />
      </div>
    </section>
  );
}
