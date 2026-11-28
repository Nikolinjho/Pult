import { cn } from "@pult/shared-ui/lib/utils";

export function PultLogo({
  alt = "",
  className = "size-4",
}: {
  alt?: string;
  className?: string;
}) {
  return (
    <img
      src="/icon-192.png"
      alt={alt}
      draggable={false}
      className={cn("object-contain", className)}
    />
  );
}
