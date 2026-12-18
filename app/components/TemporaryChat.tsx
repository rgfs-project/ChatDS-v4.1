import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

interface TemporaryChatState {
  temporary: boolean;
  setTemporary: (value: boolean) => void;
}

const TemporaryChatContext = createContext<TemporaryChatState>({
  temporary: false,
  setTemporary: () => undefined,
});

export function TemporaryChatProvider({ children }: { children: ReactNode }) {
  const [temporary, setTemporary] = useState(false);
  const value = useMemo<TemporaryChatState>(() => ({ temporary, setTemporary }), [temporary]);
  return <TemporaryChatContext.Provider value={value}>{children}</TemporaryChatContext.Provider>;
}

export function useTemporaryChat(): TemporaryChatState {
  return useContext(TemporaryChatContext);
}
