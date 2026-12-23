import { cn } from "../../lib/utils";
import { TruncateStart } from "./truncate-start";

interface FilePathLinkProps {
  path: string;
  displayName?: string;
  onClick?: () => void;
  className?: string;
  wrapOnCoarsePointer?: boolean;
}

const WRAPPED_PATH_CLASS =
  "max-md:pointer-coarse:w-auto max-md:pointer-coarse:whitespace-normal max-md:pointer-coarse:break-words max-md:pointer-coarse:text-left max-md:pointer-coarse:[direction:ltr]";

export function FilePathLink({
  path,
  displayName,
  onClick,
  className,
  wrapOnCoarsePointer = false,
}: FilePathLinkProps) {
  const baseClassName = "min-w-0 text-left text-xs leading-5";
  const text = displayName ?? path;

  if (!onClick) {
    return (
      <TruncateStart
        className={cn(
          baseClassName,
          className,
          wrapOnCoarsePointer && WRAPPED_PATH_CLASS,
        )}
        title={path}
      >
        {text}
      </TruncateStart>
    );
  }

  return (
    <button
      type="button"
      className={cn(
        baseClassName,
        "inline-flex items-center gap-1 underline-offset-2 hover:underline",
        wrapOnCoarsePointer &&
          "max-md:pointer-coarse:min-h-9 max-md:pointer-coarse:py-2",
        className,
      )}
      title={path}
      onClick={onClick}
    >
      <TruncateStart className={cn(wrapOnCoarsePointer && WRAPPED_PATH_CLASS)}>
        {text}
      </TruncateStart>
    </button>
  );
}
