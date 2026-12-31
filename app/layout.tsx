import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "BriefReady — Clear scope starts here",
  description:
    "Turn a project request into a clear, reviewable brief with source-backed details.",
};

const themeInitScript = `try{if(window.localStorage.getItem("briefready:theme")==="dark"){document.documentElement.dataset.theme="dark"}}catch{}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
