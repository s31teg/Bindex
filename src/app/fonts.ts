import localFont from "next/font/local";

// Both fonts are variable fonts vendored in ./fonts (SIL OFL 1.1, see the
// licence texts next to them). The `font-stretch` declaration exposes the
// width axis so `font-stretch: 75%` and friends work in CSS.

export const archivo = localFont({
  src: "./fonts/Archivo-Variable.woff2",
  variable: "--font-archivo",
  weight: "100 900",
  style: "normal",
  display: "swap",
  declarations: [{ prop: "font-stretch", value: "62% 125%" }],
  fallback: ["system-ui", "Helvetica Neue", "Arial", "sans-serif"],
});

export const martianMono = localFont({
  src: "./fonts/MartianMono-Variable.woff2",
  variable: "--font-martian-mono",
  weight: "100 800",
  style: "normal",
  display: "swap",
  declarations: [{ prop: "font-stretch", value: "75% 112.5%" }],
  fallback: [
    "ui-monospace",
    "SFMono-Regular",
    "Menlo",
    "Consolas",
    "monospace",
  ],
});
