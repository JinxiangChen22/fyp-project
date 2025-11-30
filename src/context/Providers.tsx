"use client";

import { ReactNode } from "react";
import { WritingProvider } from "./WritingContext";

export default function Providers({ children }: { children: ReactNode }) {
  return <WritingProvider>{children}</WritingProvider>;
}
