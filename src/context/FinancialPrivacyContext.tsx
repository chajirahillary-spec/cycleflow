'use client';

import { createContext, useContext, useState, useCallback } from 'react';

interface FinancialPrivacyContextType {
  isRevealed: boolean;
  toggleReveal: () => void;
  mask: (value: string | number | null | undefined) => string;
}

const FinancialPrivacyContext = createContext<FinancialPrivacyContextType>({
  isRevealed: false,
  toggleReveal: () => {},
  mask: () => '••••••',
});

export function FinancialPrivacyProvider({ children }: { children: React.ReactNode }) {
  const [isRevealed, setIsRevealed] = useState(false);

  const toggleReveal = useCallback(() => {
    setIsRevealed((prev) => !prev);
  }, []);

  const mask = useCallback(
    (value: string | number | null | undefined) => {
      if (!isRevealed) return '••••••';
      return value == null ? '—' : String(value);
    },
    [isRevealed]
  );

  return (
    <FinancialPrivacyContext.Provider value={{ isRevealed, toggleReveal, mask }}>
      {children}
    </FinancialPrivacyContext.Provider>
  );
}

export function useFinancialPrivacy() {
  return useContext(FinancialPrivacyContext);
}
