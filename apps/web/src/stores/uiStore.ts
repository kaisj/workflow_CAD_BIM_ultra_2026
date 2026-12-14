import { create } from "zustand";
import { persist } from "zustand/middleware";

export type ThemeName = "dark" | "light" | "contrast";

interface UiState {
  theme: ThemeName;
  density: "comfortable" | "compact";
  leftPanelOpen: boolean;
  rightPanelOpen: boolean;
  bottomPanelOpen: boolean;
  executionMode: "manual" | "simulation";
  setTheme: (t: ThemeName) => void;
  togglePanel: (which: "left" | "right" | "bottom") => void;
  setExecutionMode: (m: "manual" | "simulation") => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      theme: "dark",
      density: "comfortable",
      leftPanelOpen: true,
      rightPanelOpen: true,
      bottomPanelOpen: true,
      executionMode: "simulation", // safe by default (charter UX §4)
      setTheme: (theme) => set({ theme }),
      togglePanel: (which) =>
        set((s) => ({
          leftPanelOpen: which === "left" ? !s.leftPanelOpen : s.leftPanelOpen,
          rightPanelOpen: which === "right" ? !s.rightPanelOpen : s.rightPanelOpen,
          bottomPanelOpen: which === "bottom" ? !s.bottomPanelOpen : s.bottomPanelOpen,
        })),
      setExecutionMode: (executionMode) => set({ executionMode }),
    }),
    { name: "kjl-ui" }
  )
);
