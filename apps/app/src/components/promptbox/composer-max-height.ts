import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

export const ComposerMaxHeightContext = createContext<number | undefined>(
  undefined,
);

export const NewThreadOptionsTargetContext = createContext<HTMLElement | null>(
  null,
);

export function NewThreadOptions({ children }: { children: ReactNode }) {
  const target = useContext(NewThreadOptionsTargetContext);
  return target ? createPortal(children, target) : children;
}
