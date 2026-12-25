'use client';

import dynamic from 'next/dynamic';
import '../sections/header-navigation/style.css';
import HeroAndCustomerLogos from '../sections/hero-and-customer-logos/App.jsx';
import '../sections/hero-and-customer-logos/style.css';
import KnowledgeCaptureAnd from '../sections/knowledge-capture-and/App.jsx';
import '../sections/knowledge-capture-and/style.css';
import AgentAutomation from '../sections/agent-automation/App.jsx';
import '../sections/agent-automation/style.css';
import AgentUseCases from '../sections/agent-use-cases/App.jsx';
import '../sections/agent-use-cases/style.css';
import CustomerTestimonials from '../sections/customer-testimonials/App.jsx';
import '../sections/customer-testimonials/style.css';
import AdoptionStatistics from '../sections/adoption-statistics/App.jsx';
import '../sections/adoption-statistics/style.css';
import IndividualSubscription from '../sections/individual-subscription/App.jsx';
import '../sections/individual-subscription/style.css';
import GetStarted from '../sections/get-started/App.jsx';
import '../sections/get-started/style.css';
import '../sections/footer/style.css';

const HeaderNavigation = dynamic(() => import('../sections/header-navigation/App.jsx'), {
  ssr: false,
  loading: () => <div className="navigation" style={{ height: 64, background: '#fff' }} />,
});

const Footer = dynamic(() => import('../sections/footer/App.jsx'), {
  ssr: false,
});

export default function HomePage() {
  return (
    <div style={{ backgroundColor: '#ffffff', color: '#111111', colorScheme: 'light', minHeight: '100vh' }}>
      <div className="header-navigation-root">
        <HeaderNavigation />
      </div>
      <main>
        <div className="hero-and-customer-logos-root">
          <HeroAndCustomerLogos />
        </div>
        <div className="knowledge-capture-and-root">
          <KnowledgeCaptureAnd />
        </div>
        <div className="agent-automation-root">
          <AgentAutomation />
        </div>
        <div className="agent-use-cases-root">
          <AgentUseCases />
        </div>
        <div className="customer-testimonials-root">
          <CustomerTestimonials />
        </div>
        <div className="adoption-statistics-root">
          <AdoptionStatistics />
        </div>
        <div className="individual-subscription-root">
          <IndividualSubscription />
        </div>
        <div className="get-started-root">
          <GetStarted />
        </div>
      </main>
      <div className="footer-root">
        <Footer />
      </div>
    </div>
  );
}
