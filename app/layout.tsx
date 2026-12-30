import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "BriefReady — Clear scope starts here",
  description:
    "Turn a project request into a clear, reviewable brief with source-backed details.",
};

const themeInitScript = `try{if(window.localStorage.getItem("briefready:theme")==="light"){document.documentElement.dataset.theme="light"}}catch{}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
