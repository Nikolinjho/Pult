import { useCallback, useRef, useState } from "react";
import { z } from "zod";
import { useCopiedFeedback } from "@pult/shared-ui/copy-button";
import { appToast } from "@/components/ui/app-toast";
import { english, useTranslate, type Translate } from "@/lib/i18n";
import { getPultDesktopInfo } from "@/lib/pult-desktop";
import { getNativeShell } from "@/lib/native-shell/native-shell";
import { buildMessageClipboardHtml } from "./message-clipboard";

interface CopyToClipboardOptions {
  successMessage?: string | null;
  errorMessage?: string | null;
  imageUrl?: string;
}

async function convertImageBlobToPng(blob: Blob): Promise<Blob> {
  if (blob.type.toLowerCase() === "image/png") {
    return blob;
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = document.createElement("img");
    image.src = objectUrl;
    await image.decode();

    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("The browser cannot convert the clipboard image");
    }
    context.drawImage(image, 0, 0);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((pngBlob) => {
        if (pngBlob) {
          resolve(pngBlob);
          return;
        }
        reject(new Error("The browser cannot encode the clipboard image"));
      }, "image/png");
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function fetchClipboardImage(imageUrl: string): Promise<Blob> {
  const response = await fetch(imageUrl);
  if (!response.ok) {
    throw new Error(
      `The clipboard image request failed with ${response.status}`,
    );
  }
  return convertImageBlobToPng(await response.blob());
}

export interface ClipboardContent {
  text: string;
  html?: string;
}

async function writeWithDesktopClipboard(
  content: ClipboardContent,
): Promise<boolean> {
  const desktop = getPultDesktopInfo();
  if (desktop?.writeClipboard === undefined) return false;
  try {
    await desktop.writeClipboard(content);
    return true;
  } catch {
    return false;
  }
}

async function writeWithClipboardApi({
  text,
  html,
}: ClipboardContent): Promise<boolean> {
  if (typeof navigator === "undefined") return false;
  try {
    if (html === undefined) {
      if (typeof navigator.clipboard?.writeText !== "function") return false;
      await navigator.clipboard.writeText(text);
      return true;
    }
    if (
      typeof navigator.clipboard?.write !== "function" ||
      typeof ClipboardItem === "undefined"
    ) {
      return false;
    }
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/plain": new Blob([text], { type: "text/plain" }),
        "text/html": new Blob([html], { type: "text/html" }),
      }),
    ]);
    return true;
  } catch {
    return false;
  }
}

function writeWithCopyCommand({ text, html }: ClipboardContent): boolean {
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    typeof document.execCommand !== "function"
  ) {
    return false;
  }

  let written = false;
  const writeCopiedContent = (event: ClipboardEvent) => {
    if (!event.clipboardData) return;
    event.clipboardData.setData("text/plain", text);
    if (html !== undefined) event.clipboardData.setData("text/html", html);
    event.preventDefault();
    event.stopImmediatePropagation();
    written = true;
  };
  window.addEventListener("copy", writeCopiedContent, true);
  try {
    return document.execCommand("copy") && written;
  } catch {
    return false;
  } finally {
    window.removeEventListener("copy", writeCopiedContent, true);
  }
}

export async function copyToClipboard(
  content: ClipboardContent,
): Promise<boolean> {
  return (
    (await writeWithDesktopClipboard(content)) ||
    (await writeWithClipboardApi(content)) ||
    writeWithCopyCommand(content)
  );
}

async function copyTextAndImageToClipboard(
  text: string,
  imageUrl: string,
): Promise<boolean> {
  const shell = getNativeShell();
  if (typeof window === "undefined") return false;
  let image: URL;
  try {
    image = new URL(imageUrl, window.location.href);
  } catch {
    return false;
  }
  const absoluteImageUrl = image.href;
  const html = text ? buildMessageClipboardHtml(text, absoluteImageUrl) : "";
  if (html && shell?.copyRichText) {
    if (
      image.origin !== window.location.origin ||
      !["http:", "https:"].includes(image.protocol) ||
      image.username ||
      image.password
    )
      return false;
    try {
      const result = await shell.copyRichText(text, html);
      return z.object({ copied: z.literal(true) }).safeParse(result).success;
    } catch {
      return false;
    }
  }
  if (shell?.copyTextAndImage) {
    try {
      const result = await shell.copyTextAndImage(text, absoluteImageUrl);
      return z.object({ copied: z.literal(true) }).safeParse(result).success;
    } catch {
      return false;
    }
  }
  if (
    typeof navigator === "undefined" ||
    typeof navigator.clipboard?.write !== "function" ||
    typeof ClipboardItem === "undefined"
  ) {
    return false;
  }

  try {
    const imageBlob = fetchClipboardImage(imageUrl);
    void imageBlob.catch(() => undefined);
    const clipboardData: Record<string, Blob | Promise<Blob>> = {
      "image/png": imageBlob,
    };
    if (text.length > 0) {
      clipboardData["text/plain"] = new Blob([text], { type: "text/plain" });
      clipboardData["text/html"] = new Blob([html], { type: "text/html" });
    }
    await navigator.clipboard.write([new ClipboardItem(clipboardData)]);
    return true;
  } catch {
    return false;
  }
}

async function copyWithFeedback(
  text: string,
  options: CopyToClipboardOptions,
  t: Translate,
): Promise<"copied" | "text-only" | "failed"> {
  const {
    successMessage = t("Copied"),
    errorMessage = t("Failed to copy"),
    imageUrl,
  } = options;
  const copied = imageUrl
    ? await copyTextAndImageToClipboard(text, imageUrl)
    : await copyToClipboard({ text });
  if (copied) {
    if (successMessage) appToast.success(successMessage);
    return "copied";
  }
  if (imageUrl && text && (await copyToClipboard({ text }))) {
    appToast.success(t("Copied text; image could not be copied"));
    return "text-only";
  }
  if (errorMessage) appToast.error(errorMessage);
  return "failed";
}

export async function copyToClipboardWithToast(
  text: string,
  options: CopyToClipboardOptions = {},
  t: Translate = english,
): Promise<boolean> {
  return (await copyWithFeedback(text, options, t)) !== "failed";
}

export interface ClipboardCopyOptions extends CopyToClipboardOptions {
  text: string;
}

export function useClipboardCopy({
  text,
  successMessage = null,
  errorMessage,
  imageUrl,
}: ClipboardCopyOptions) {
  const t = useTranslate();
  const { copied, markCopied } = useCopiedFeedback();
  const [textOnly, setTextOnly] = useState(false);
  const pending = useRef(false);

  const copy = useCallback(async () => {
    if ((!text && !imageUrl) || copied || pending.current) return;
    pending.current = true;
    const result = await copyWithFeedback(
      text,
      { successMessage, errorMessage, imageUrl },
      t,
    ).finally(() => {
      pending.current = false;
    });
    if (result === "failed") return;
    setTextOnly(result === "text-only");
    markCopied();
  }, [text, imageUrl, copied, successMessage, errorMessage, t, markCopied]);

  return { copied, copy, textOnly: copied && textOnly };
}
