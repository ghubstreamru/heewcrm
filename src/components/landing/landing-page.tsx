import React from "react";
import { LandingNavbar } from "./landing-navbar";
import { HeroSection } from "./hero-section";
import { LogoMarquee } from "./logo-marquee";
import { BentoFeatures } from "./bento-features";
import { RoleTabsSection } from "./role-tabs-section";
import { RoutineComparisonSection } from "./routine-comparison-section";
import { MetricsDarkSection } from "./metrics-dark-section";
import { PricingSection } from "./pricing-section";
import { CtaBanner } from "./cta-banner";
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
    <div className="min-h-screen bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50 flex flex-col antialiased selection:bg-indigo-500/20">
      <LandingNavbar
        onLoginClick={onLoginClick}
        onRegisterClick={onRegisterClick}
        onDemoLoginClick={onDemoLoginClick}
      />
      <main className="flex-1">
        <HeroSection
          onRegisterClick={onRegisterClick}
          onDemoLoginClick={onDemoLoginClick}
        />
        <LogoMarquee />
        <BentoFeatures />
        <RoleTabsSection />
        <RoutineComparisonSection
          onRegisterClick={onRegisterClick}
          onDemoLoginClick={onDemoLoginClick}
        />
        <MetricsDarkSection />
        <PricingSection onRegisterClick={onRegisterClick} />
        <CtaBanner
          onRegisterClick={onRegisterClick}
          onDemoLoginClick={onDemoLoginClick}
        />
      </main>
      <LandingFooter />
    </div>
  );
};
