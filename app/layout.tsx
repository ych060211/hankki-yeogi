import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ConsumerProvider } from "./consumer/consumer-state";
import "./globals.css";

export const metadata: Metadata = {
  title: "한끼, 여기",
  description: "동네 음식점을 발견하고 우리 가게를 알리는 곳",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body><ConsumerProvider>{children}</ConsumerProvider></body>
    </html>
  );
}
