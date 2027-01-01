import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
import "./motion.css";
import "./view-mode.css";
import "./mobile.css";
import { ViewMode } from "./components/ViewMode";
import Workspace from "./components/Workspace";
import NotificationProvider from "./components/NotificationProvider";

export const metadata: Metadata = {
  title: "PrahariPay · Merchant dashboard",
  description:
    "Review payments, create QR codes and manage your PrahariPay account.",
  icons: { icon: "/mark.svg" },
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <ViewMode>
          <Workspace>{children}</Workspace>
          <NotificationProvider />
        </ViewMode>
      </body>
    </html>
  );
}
