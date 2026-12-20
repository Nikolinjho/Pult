import {
  forwardRef,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";
import { cn } from "@pult/shared-ui/lib/utils";
import { useClipboardCopy, type ClipboardCopyOptions } from "@/lib/clipboard";
import { useTranslate } from "@/lib/i18n";
import {
  CopyableInlineLabelView,
  CopyIconButton,
} from "@pult/shared-ui/copy-button";

interface CopyButtonProps
  extends
    ClipboardCopyOptions,
    Omit<ComponentPropsWithoutRef<"button">, "type" | "onClick" | "title"> {
  iconClassName?: string;
  label?: string;
}

export const CopyButton = forwardRef<HTMLButtonElement, CopyButtonProps>(
  function CopyButton(
    { text, successMessage, errorMessage, imageUrl, ...rest },
    ref,
  ) {
    const t = useTranslate();
    const { copied, copy, textOnly } = useClipboardCopy({
      text,
      successMessage,
      errorMessage,
      imageUrl,
    });
    const feedback =
      imageUrl && copied ? t(textOnly ? "Text only" : "Copied") : null;

    return (
      <CopyIconButton
        ref={ref}
        {...rest}
        label={feedback ?? rest.label}
        aria-live={imageUrl ? "polite" : rest["aria-live"]}
        copied={copied && !textOnly}
        className={cn(
          rest.className,
          feedback &&
            "min-w-5 w-auto gap-1 text-xs opacity-100 max-md:pointer-coarse:min-w-7 max-md:pointer-coarse:w-auto [&_[data-icon-root]]:shrink-0",
          feedback &&
            (textOnly
              ? "text-warning-text hover:text-warning-text"
              : "text-success-foreground hover:text-success-foreground"),
        )}
        onCopy={() => {
          void copy();
        }}
      >
        {feedback && (
          <span className="truncate motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-left-2 motion-safe:duration-200">
            {feedback}
          </span>
        )}
      </CopyIconButton>
    );
  },
);

interface CopyableInlineLabelProps extends ClipboardCopyOptions {
  label: string;
  title?: string;
  children?: ReactNode;
}

export function CopyableInlineLabel({
  text,
  label,
  title,
  successMessage,
  errorMessage,
  children,
}: CopyableInlineLabelProps) {
  const { copied, copy } = useClipboardCopy({
    text,
    successMessage,
    errorMessage,
  });

  return (
    <CopyableInlineLabelView
      text={text}
      label={label}
      title={title}
      copied={copied}
      onCopy={() => {
        void copy();
      }}
    >
      {children}
    </CopyableInlineLabelView>
  );
}
