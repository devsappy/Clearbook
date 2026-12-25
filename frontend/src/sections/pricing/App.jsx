"use client";

import React, { useState } from "react";
import Link from "next/link";

function NirvulPricingBrand() {
  return (
    <div className="nirvul-brand-lockup" aria-label="Clearbook" role="img">
      <svg
        viewBox="0 0 32 32"
        className="nirvul-leaf-mark"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="3.5" y="3.5" width="25" height="25" rx="8.5" />
        <path d="M16 23.5v-9" />
        <path d="M16 16c0-4.2 2.9-6.9 7-6.9 0 4.2-2.9 6.9-7 6.9Z" />
        <path d="M16 19c0-3.3-2.3-5.4-5.6-5.4 0 3.3 2.3 5.4 5.6 5.4Z" />
      </svg>
      <span className="nirvul-wordmark">Clearbook</span>
    </div>
  );
}

function PlanCard({ plus = false, isSignedIn = false }) {
  const freeHref = isSignedIn ? "/dashboard" : "/signup";
  const plusHref = isSignedIn ? "/dashboard" : "/signup";

  const handlePlanIntent = () => {
    if (typeof window === "undefined") return;
    if (plus) {
      if (isSignedIn) {
        sessionStorage.setItem("nirvul_pending_tab", "settings");
        sessionStorage.setItem("nirvul_pending_section", "billing");
      } else {
        sessionStorage.setItem("nirvul_selected_plan", "plus");
      }
    } else if (!isSignedIn) {
      sessionStorage.removeItem("nirvul_selected_plan");
    }
  };

  return (
    <article className={`plan-card ${plus ? "plus" : ""}`}>
      <div className="paper" aria-hidden="true" />
      <div className="card-content">
        <div className="plan-heading">
          {plus ? (
            <div className="brand">
              <NirvulPricingBrand />
              <span className="badge">Plus</span>
            </div>
          ) : (
            <h3 className="plan-name">Free</h3>
          )}
          <h3 className="description">
            {plus
              ? "Designed to effortlessly fit into your everyday store flow."
              : "Full ledger access, great if you run one store each week."}
          </h3>
        </div>
        <div className="plan-bottom">
          <div className="price-block">
            {plus && <span className="old-price">$8.0</span>}
            <p className="price">
              <span className="amount">{plus ? "$6.4" : "$0"} </span>
              <span className="period">
                /<span>month</span>
              </span>
            </p>
          </div>
          <Link className="plan-button" href={plus ? plusHref : freeHref} onClick={handlePlanIntent}>
            {plus ? "Upgrade to Plus" : "Get Started"}
          </Link>
        </div>
      </div>
    </article>
  );
}

export default function App({ isSignedIn = false } = {}) {
  const [showGroupInfo, setShowGroupInfo] = useState(false);

  const handleGroupCtaIntent = () => {
    if (typeof window === "undefined") return;
    if (isSignedIn) {
      sessionStorage.setItem("nirvul_pending_tab", "settings");
      sessionStorage.setItem("nirvul_pending_section", "billing");
    } else {
      sessionStorage.setItem("nirvul_selected_plan", "plus");
    }
  };

  return (
    <div className="pricing-shell">
      <section className="pricing" aria-labelledby="pricing-title">
        <div className="intro">
          <p className="eyebrow">Pricing</p>
          <h2 id="pricing-title">Your pace, your plan</h2>
          <p className="subtitle">
            Start with one store ledger, or scale across every warehouse and courier.
          </p>
        </div>
        <div className="plans">
          <PlanCard isSignedIn={isSignedIn} />
          <PlanCard plus isSignedIn={isSignedIn} />
        </div>
        <div className="group-wrap">
          <button
            type="button"
            className="group-link"
            aria-expanded={showGroupInfo}
            onClick={() => setShowGroupInfo((v) => !v)}
          >
            <span>Learn more about group discounts</span>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              style={{
                transform: showGroupInfo ? "rotate(90deg)" : "none",
                transition: "transform 0.2s ease",
              }}
            >
              <path d="M5 12h14m-7-7 7 7-7 7" />
            </svg>
          </button>

          {showGroupInfo && (
            <div className="group-details" role="region" aria-label="Group & multi-store discounts">
              <p>
                Running 3+ storefronts or an agency team on <strong>Clearbook</strong>? Multi-store billing bundles include unlimited role seats, courier auto-reconciliation, and 25% off per additional store workspace.
              </p>
              <Link
                className="group-cta"
                href={isSignedIn ? "/dashboard" : "/signup"}
                onClick={handleGroupCtaIntent}
              >
                {isSignedIn ? "Manage plan in Billing" : "Create Multi-Store Account"}
              </Link>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
