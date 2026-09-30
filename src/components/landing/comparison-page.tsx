import React from "react";
import { LandingNavbar } from "@/components/landing/landing-navbar";
import { LandingFooter } from "@/components/landing/landing-footer";
import { RoutineComparisonSection } from "@/components/landing/routine-comparison-section";

interface ComparisonPageProps {
  onLoginClick?: () => void;
  onRegisterClick: () => void;
  onDemoLoginClick?: () => void;
}

export const ComparisonPage: React.FC<ComparisonPageProps> = ({
  onLoginClick = () => { window.location.href = "/login"; },
  onRegisterClick,
  onDemoLoginClick,
}) => {
  return (
    <div className="min-h-screen bg-white text-zinc-900 flex flex-col antialiased selection:bg-indigo-500/20">
      <LandingNavbar
        onLoginClick={onLoginClick}
        onRegisterClick={onRegisterClick}
        onDemoLoginClick={onDemoLoginClick}
      />

      <main className="flex-1 bg-white dark:bg-zinc-950">
        <RoutineComparisonSection
          onRegisterClick={onRegisterClick}
          onDemoLoginClick={onDemoLoginClick}
        />
      </main>

      <LandingFooter />
    </div>
  );
};
