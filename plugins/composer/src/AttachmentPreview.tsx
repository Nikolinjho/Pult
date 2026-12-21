import { useTranslate, useComposerLanguage } from "./language";
import { VideoThumbnail } from "@/components/ui/video-thumbnail";
import { useEffect, useState } from "react";
import {
  experimental_ImageLightbox as ImageLightbox,
  experimental_useComposerRenderer as useComposerRenderer,
  type ComposerAttachment,
  type ExperimentalComposerPendingUpload as PendingAttachmentUpload,
  type ExperimentalComposerRendererApi,
} from "@pult/plugin-sdk/app";
import {
  isImageAttachment,
  isVideoAttachment,
  wrappedIndex,
} from "./attachments";
import { Icon } from "@/components/ui/icon";
import {
  AttachmentMentionHandle,
  type AttachmentMentionAction,
} from "./AttachmentMentionHandle";

function resolveAttachmentPreviewSrc(
  renderer: ExperimentalComposerRendererApi,
  path: string,
  attachmentProjectId: string | undefined,
): string {
  return renderer.attachmentSrc(path, attachmentProjectId);
}

const FILE_ATTACHMENT_PILL_CLASS =
  "inline-flex max-w-full items-center gap-1 rounded-md bg-surface-recessed px-2 py-0.5 text-xs text-muted-foreground";

interface AttachmentPreviewProps {
  attachments: readonly ComposerAttachment[];
  pendingUploads?: readonly PendingAttachmentUpload[];
  compact?: boolean;
  mentionAction?: AttachmentMentionAction;
  attachmentProjectId?: string;
  expandedImageIndex: number | null;
  onExpandedImageIndexChange: (index: number | null) => void;
  onRemoveAttachment?: (path: string) => void;
}

function isImageUpload(upload: PendingAttachmentUpload): boolean {
  return (
    upload.file.type.startsWith("image/") ||
    isVideoAttachment({ path: upload.file.name, mimeType: upload.file.type })
  );
}

function ImageUploadPreview({ file }: { file: File }) {
  const t = useTranslate();
  const [previewUrl, setPreviewUrl] = useState<string>();
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <div
      role="status"
      aria-label={t("Uploading {file}").replace("{file}", () => file.name)}
      className="relative shrink-0 overflow-hidden rounded-md bg-surface-recessed"
    >
      <span className="block h-16 w-24">
        {previewUrl ? (
          isVideoAttachment({ path: file.name, mimeType: file.type }) ? (
            <VideoThumbnail src={previewUrl} className="opacity-50" />
          ) : (
            <img
              src={previewUrl}
              alt=""
              className="size-full object-cover opacity-50"
            />
          )
        ) : null}
      </span>
      <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-background/90 py-1 text-xs text-foreground">
        <Icon
          name="Loading"
          className="size-3 animate-spin motion-reduce:animate-none"
        />
        {t("Uploading")}
      </span>
    </div>
  );
}

function FileAttachmentName({
  attachment,
  action,
}: {
  attachment: ComposerAttachment;
  action: AttachmentMentionAction | undefined;
}) {
  const { name, path } = attachment;
  const mention = { kind: "attachment" as const, path, label: name };
  const open = useComposerRenderer().input.resolveMentionLink(mention);
  const label = open ? (
    <button
      type="button"
      onMouseDown={(event) => event.preventDefault()}
      onClick={open}
      className="min-w-0 wrap-anywhere text-left hover:underline focus-visible:outline-none focus-visible:underline"
    >
      {name}
    </button>
  ) : (
    <span className="min-w-0 wrap-anywhere">{name}</span>
  );
  if (
    !action ||
    attachment.hostId !== undefined ||
    /\.(?:avif|bmp|gif|heic|heif|ico|jfif|jpe?g|png|svgz?|tiff?|webp)$/iu.test(
      name,
    )
  ) {
    return label;
  }
  return (
    <AttachmentMentionHandle {...action} mention={mention}>
      {label}
    </AttachmentMentionHandle>
  );
}

function FileUploadPreview({ file }: { file: File }) {
  const t = useTranslate();
  return (
    <span
      role="status"
      aria-label={t("Uploading {file}").replace("{file}", () => file.name)}
      className={FILE_ATTACHMENT_PILL_CLASS}
    >
      <span className="min-w-0 wrap-anywhere">{file.name}</span>
      <span className="inline-flex size-4 shrink-0 items-center justify-center">
        <Icon
          name="Loading"
          className="size-3 animate-spin motion-reduce:animate-none"
        />
      </span>
    </span>
  );
}

export function AttachmentPreview({
  attachments,
  pendingUploads = [],
  compact = false,
  mentionAction,
  attachmentProjectId,
  expandedImageIndex,
  onExpandedImageIndexChange,
  onRemoveAttachment,
}: AttachmentPreviewProps) {
  const t = useTranslate();
  const renderer = useComposerRenderer();
  const imageAttachments = attachments.filter(
    (attachment) =>
      isImageAttachment(attachment) || isVideoAttachment(attachment),
  );
  const nonImageAttachments = attachments.filter(
    (attachment) =>
      !isImageAttachment(attachment) && !isVideoAttachment(attachment),
  );
  const imageUploads = pendingUploads.filter(isImageUpload);
  const fileUploads = pendingUploads.filter((upload) => !isImageUpload(upload));
  const attachmentImageItems = imageAttachments.map((attachment) => ({
    mediaType: isVideoAttachment(attachment)
      ? ("video" as const)
      : ("image" as const),
    alt: attachment.name,
    src: resolveAttachmentPreviewSrc(
      renderer,
      attachment.path,
      attachment.sourceProjectId ?? attachmentProjectId,
    ),
  }));
  const hasMultipleAttachmentImages = imageAttachments.length > 1;
  const currentAttachmentImage =
    expandedImageIndex !== null
      ? (attachmentImageItems[expandedImageIndex] ?? null)
      : null;

  useEffect(() => {
    if (expandedImageIndex === null) return;
    if (expandedImageIndex < imageAttachments.length) return;
    onExpandedImageIndexChange(null);
  }, [expandedImageIndex, imageAttachments.length, onExpandedImageIndexChange]);

  const ru = useComposerLanguage() === "ru";
  const attachmentCount = attachments.length;
  const uploadingCount = pendingUploads.length;
  if (attachmentCount + uploadingCount === 0) {
    return null;
  }

  return (
    <>
      {compact ? (
        <span
          data-promptbox-attachments=""
          role={uploadingCount > 0 ? "status" : "img"}
          aria-label={[
            attachmentCount > 0
              ? ru
                ? `Вложений — ${attachmentCount}`
                : `${attachmentCount} ${attachmentCount === 1 ? "attachment" : "attachments"}`
              : null,
            uploadingCount > 0
              ? ru
                ? `Загружается — ${uploadingCount}`
                : `${uploadingCount} uploading`
              : null,
          ]
            .filter(Boolean)
            .join(", ")}
          className="ml-3 inline-flex h-7 shrink-0 items-center gap-0.5 rounded-md bg-surface-recessed px-1.5 text-xs text-muted-foreground"
        >
          <Icon name="Paperclip" className="size-3.5" />
          <span aria-hidden="true">{attachmentCount + uploadingCount}</span>
          {uploadingCount > 0 ? (
            <Icon
              name="Loading"
              className="size-3.5 animate-spin motion-reduce:animate-none"
            />
          ) : null}
        </span>
      ) : (
        <div className="mx-3 mb-1 mt-1">
          {imageAttachments.length > 0 || imageUploads.length > 0 ? (
            <div className="mb-1.5 flex flex-wrap gap-2">
              {imageAttachments.map((attachment, index) => (
                <div key={`${attachment.path}-${index}`} className="relative">
                  <button
                    type="button"
                    className="block cursor-zoom-in overflow-hidden rounded-md bg-surface-recessed focus-visible:outline-2 focus-visible:outline-ring"
                    onClick={() => onExpandedImageIndexChange(index)}
                    aria-label={attachment.name}
                  >
                    {isVideoAttachment(attachment) ? (
                      <VideoThumbnail src={attachmentImageItems[index]!.src} />
                    ) : (
                      <img
                        src={attachmentImageItems[index]?.src}
                        alt={attachment.name}
                        className="h-16 w-24 object-cover"
                        loading="lazy"
                        decoding="async"
                      />
                    )}
                  </button>
                  {onRemoveAttachment ? (
                    <button
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={(event) => {
                        event.currentTarget.blur();
                        onRemoveAttachment(attachment.path);
                      }}
                      className="group/attachment-remove-image absolute right-0 top-0 z-10 inline-flex size-6 items-center justify-center rounded-full text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring max-md:pointer-coarse:-right-1 max-md:pointer-coarse:-top-1 max-md:pointer-coarse:size-7"
                      aria-label={t("Remove {file}").replace(
                        "{file}",
                        () => attachment.name,
                      )}
                    >
                      <span className="inline-flex size-4 items-center justify-center rounded-full bg-black/55 transition-colors group-hover/attachment-remove-image:bg-black/70">
                        <Icon name="X" className="size-3" />
                      </span>
                    </button>
                  ) : null}
                </div>
              ))}
              {imageUploads.map((upload) => (
                <ImageUploadPreview key={upload.id} file={upload.file} />
              ))}
            </div>
          ) : null}

          {nonImageAttachments.length > 0 || fileUploads.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {nonImageAttachments.map((attachment) => (
                <span
                  key={attachment.path}
                  className={FILE_ATTACHMENT_PILL_CLASS}
                >
                  <FileAttachmentName
                    attachment={attachment}
                    action={mentionAction}
                  />
                  {onRemoveAttachment ? (
                    <span className="relative size-6 shrink-0 max-md:pointer-coarse:size-7">
                      <button
                        type="button"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={(event) => {
                          event.currentTarget.blur();
                          onRemoveAttachment(attachment.path);
                        }}
                        className="group/attachment-remove-file absolute left-1/2 top-1/2 inline-flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring max-md:pointer-coarse:size-7"
                        aria-label={t("Remove {file}").replace(
                          "{file}",
                          () => attachment.name,
                        )}
                      >
                        <span className="inline-flex size-4 items-center justify-center rounded transition-colors group-hover/attachment-remove-file:bg-state-hover">
                          <Icon name="X" className="size-3" />
                        </span>
                      </button>
                    </span>
                  ) : null}
                </span>
              ))}
              {fileUploads.map((upload) => (
                <FileUploadPreview key={upload.id} file={upload.file} />
              ))}
            </div>
          ) : null}
        </div>
      )}

      <ImageLightbox
        imageSrc={currentAttachmentImage?.src ?? null}
        imageAlt={currentAttachmentImage?.alt ?? t("Attached image")}
        title={t("Attached media preview")}
        mediaType={currentAttachmentImage?.mediaType}
        hasMultipleImages={hasMultipleAttachmentImages}
        onPrevious={() => {
          onExpandedImageIndexChange(
            expandedImageIndex === null || attachmentImageItems.length <= 1
              ? expandedImageIndex
              : wrappedIndex({
                  currentIndex: expandedImageIndex,
                  direction: "previous",
                  itemCount: attachmentImageItems.length,
                }),
          );
        }}
        onNext={() => {
          onExpandedImageIndexChange(
            expandedImageIndex === null || attachmentImageItems.length <= 1
              ? expandedImageIndex
              : wrappedIndex({
                  currentIndex: expandedImageIndex,
                  direction: "next",
                  itemCount: attachmentImageItems.length,
                }),
          );
        }}
        onClose={() => onExpandedImageIndexChange(null)}
      />
    </>
  );
}
