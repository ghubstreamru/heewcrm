import React from "react";
import { HeroSection } from "./hero-section";
import { LogoMarquee } from "./logo-marquee";
import { RoleTabsSection } from "./role-tabs-section";
import { MetricsDarkSection } from "./metrics-dark-section";
import { PricingSection } from "./pricing-section";
import { KnowledgeSharingSection } from "./knowledge-sharing-section";
import { LandingFooter } from "./landing-footer";

interface LandingPageProps {
  onLoginClick: () => void;
  onRegisterClick: () => void;
  onDemoLoginClick?: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onLoginClick,
  onRegisterClick,
  onDemoLoginClick,
}) => {
  return (
    <div className="min-h-screen bg-white text-zinc-900 flex flex-col antialiased selection:bg-indigo-500/20">
      <main className="flex-1">
        <HeroSection
          onLoginClick={onLoginClick}
          onRegisterClick={onRegisterClick}
          onDemoLoginClick={onDemoLoginClick}
        />
        <LogoMarquee />
        <RoleTabsSection />
        <PricingSection onRegisterClick={onRegisterClick} />
        <MetricsDarkSection />
        <KnowledgeSharingSection />
      </main>
      <LandingFooter />
    </div>
  );
};
