import { createContext, useContext, type ReactNode } from "react";
import type { ExperimentalDiffLineComments } from "@pult/plugin-sdk";

export type UseDiffFileLineComments = (
  path: string,
) => ExperimentalDiffLineComments | undefined;

const useNoLineComments: UseDiffFileLineComments = () => undefined;

const DiffFileLineCommentsContext =
  createContext<UseDiffFileLineComments>(useNoLineComments);

export function DiffFileLineCommentsProvider({
  useLineComments,
  children,
}: {
  useLineComments: UseDiffFileLineComments;
  children: ReactNode;
}) {
  return (
    <DiffFileLineCommentsContext.Provider value={useLineComments}>
      {children}
    </DiffFileLineCommentsContext.Provider>
  );
}

export function useDiffFileLineComments(
  path: string,
): ExperimentalDiffLineComments | undefined {
  "use no memo";
  const useLineComments = useContext(DiffFileLineCommentsContext);
  return useLineComments(path);
}
