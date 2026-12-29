"use client";

import { SessionProvider } from "next-auth/react";


const basePath = "/coursework";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
      <SessionProvider basePath={`${basePath}/api/auth`}>
        {children}
      </SessionProvider>
  );
}