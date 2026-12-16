import React, { createContext, useContext, useState, useEffect } from "react";
import { Appearance, ColorSchemeName } from "react-native";

type Theme = "light" | "dark";

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
  colors: {
    background: string;
    surface: string;
    text: string;
    textSecondary: string;
    primary: string;
    secondary: string;
    border: string;
    error: string;
    success: string;
  };
}

const lightColors = {
  background: "#f8f8f8",
  surface: "#ffffff",
  text: "#1a1a1a",
  textSecondary: "#666666",
  primary: "#007AFF",
  secondary: "#5856D6",
  border: "#e0e0e0",
  error: "#FF3B30",
  success: "#34C759",
};

const darkColors = {
  background: "#1a1a1a",
  surface: "#282828",
  text: "#f0f0f0",
  textSecondary: "#cccccc",
  primary: "#0A84FF",
  secondary: "#5E5CE6",
  border: "#383838",
  error: "#FF453A",
  success: "#32D74B",
};

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem("theme") as Theme | null;
    if (saved) return saved;
    return Appearance.getColorScheme() === "dark" ? "dark" : "light";
  });

  useEffect(() => {
    localStorage.setItem("theme", theme);
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === "light" ? "dark" : "light"));
  };

  const setTheme = (theme: Theme) => {
    setTheme(theme);
  };

  const colors = theme === "dark" ? darkColors : lightColors;

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme, colors }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}