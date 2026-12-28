import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ConsoleShell } from "../components/console-shell";
import { WorkspaceProvider } from "../components/workspace-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "DSK Database Platform",
    template: "%s · DSK Platform",
  },
  description: "A secure developer console for DSK database projects and identity.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <WorkspaceProvider>
          <ConsoleShell>{children}</ConsoleShell>
        </WorkspaceProvider>
      </body>
    </html>
  );
}
