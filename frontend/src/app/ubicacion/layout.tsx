import type { ReactNode } from "react";
import { MarcoConductor } from "../../components/MarcoConductor";

export default function Layout({ children }: { children: ReactNode }) {
  return <MarcoConductor>{children}</MarcoConductor>;
}
