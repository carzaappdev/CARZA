'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { FileTextIcon, UploadIcon } from 'lucide-react';
import { toast } from 'sonner';
import {
  DEALER_DOCUMENTS_MAX,
  DEALER_DOCUMENT_KINDS,
  DEALER_DOCUMENT_KIND_LABELS,
  DEALER_DOCUMENT_MAX_BYTES,
  DEALER_DOCUMENT_TYPES,
  type DealerDocumentKind,
} from '@carza/shared';
import { FormMessage } from '@/components/auth/fields';
import { addDealerDocument, openDealerDocument, removeDealerDocument } from '@/lib/actions/dealer';
import { uploadFile } from '@/lib/upload';
import { formatDay } from './ui';

export type DealerDocument = {
  id: string;
  kind: string;
  file_name: string;
  created_at: string;
};

const kindLabel = (kind: string) =>
  DEALER_DOCUMENT_KIND_LABELS[kind as DealerDocumentKind] ?? 'Document';

/** Opens a private document through a link that works for one minute, made for this viewer. */
export function OpenDocumentButton({ documentId }: { documentId: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await openDealerDocument({ documentId });
          if (!result.ok) return void toast.error(result.error.message);
          window.open(result.data.url, '_blank', 'noopener,noreferrer');
        })
      }
      className="focus-visible:ring-ring/50 rounded-lg border px-3 py-1.5 text-xs font-bold outline-none focus-visible:ring-[3px] disabled:opacity-60"
    >
      {pending ? 'Opening…' : 'Open'}
    </button>
  );
}

/** The list of documents on an application, each with Open (and Remove while the application is open). */
export function DocumentList({
  documents,
  canRemove,
  timeZone,
}: {
  documents: DealerDocument[];
  canRemove: boolean;
  /** The dealership's: the server and the browser then name the same day. */
  timeZone: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  if (!documents.length) return null;
  return (
    <ul className="divide-y rounded-xl border">
      {documents.map((doc) => (
        <li key={doc.id} className="flex items-center gap-3 px-3 py-3">
          <FileTextIcon className="text-muted-foreground size-5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{kindLabel(doc.kind)}</span>
            <span className="text-muted-foreground block truncate text-xs">
              {doc.file_name} · {formatDay(doc.created_at, timeZone)}
            </span>
          </span>
          <OpenDocumentButton documentId={doc.id} />
          {canRemove ? (
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  const result = await removeDealerDocument({ documentId: doc.id });
                  if (!result.ok) return void toast.error(result.error.message);
                  router.refresh();
                })
              }
              className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 rounded-lg px-2 py-1.5 text-xs font-bold outline-none focus-visible:ring-[3px] disabled:opacity-60"
            >
              Remove
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * Adds a verification document: choose what it is, pick a PDF or photo, and it goes straight to the
 * private bucket. Only the dealership's owner can do this, and only they and Carza can open the file.
 */
export function DocumentUpload({ dealershipId, count }: { dealershipId: string; count: number }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<DealerDocumentKind>('license');
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const full = count >= DEALER_DOCUMENTS_MAX;

  async function onPick(file: File | undefined) {
    if (input.current) input.current.value = '';
    if (!file) return;
    setError(null);
    const contentType = DEALER_DOCUMENT_TYPES.find((type) => type === file.type);
    if (!contentType) return setError('Choose a PDF, JPEG, PNG or WebP file.');
    if (file.size > DEALER_DOCUMENT_MAX_BYTES) return setError('That file is larger than 10 MB.');

    setProgress(0);
    const uploaded = await uploadFile(
      { bucket: 'dealer-documents', targetId: dealershipId },
      file,
      contentType,
      { onProgress: setProgress },
    );
    if ('error' in uploaded) {
      setProgress(null);
      return setError(uploaded.error);
    }
    const saved = await addDealerDocument({
      dealershipId,
      kind,
      path: uploaded.path,
      fileName: file.name,
      contentType,
    });
    setProgress(null);
    if (!saved.ok) return setError(saved.error.message);
    router.refresh();
  }

  if (full)
    return (
      <p className="text-muted-foreground text-sm">
        This application has the most documents it can hold ({DEALER_DOCUMENTS_MAX}).
      </p>
    );
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <label htmlFor="document-kind" className="text-sm font-semibold">
          What is this document?
        </label>
        <select
          id="document-kind"
          value={kind}
          onChange={(e) => setKind(e.target.value as DealerDocumentKind)}
          className="border-input bg-background focus-visible:border-foreground focus-visible:ring-foreground/10 h-12 w-full rounded-full border px-4 text-base outline-none focus-visible:ring-4"
        >
          {DEALER_DOCUMENT_KINDS.map((k) => (
            <option key={k} value={k}>
              {DEALER_DOCUMENT_KIND_LABELS[k]}
            </option>
          ))}
        </select>
      </div>
      <input
        ref={input}
        type="file"
        accept={DEALER_DOCUMENT_TYPES.join(',')}
        className="sr-only"
        aria-label="Choose a document to upload"
        onChange={(e) => void onPick(e.target.files?.[0])}
      />
      <button
        type="button"
        disabled={progress !== null}
        onClick={() => input.current?.click()}
        className="focus-visible:ring-ring/50 flex h-12 items-center justify-center gap-2 rounded-full border text-sm font-bold outline-none focus-visible:ring-[3px] disabled:opacity-60"
      >
        <UploadIcon className="size-4" aria-hidden />
        {progress === null ? 'Upload a document' : `Uploading… ${Math.round(progress * 100)}%`}
      </button>
      <p className="text-muted-foreground text-xs">PDF, JPEG, PNG or WebP, up to 10 MB each.</p>
      <p className="text-muted-foreground text-xs">
        Only your business’s owner and Carza’s review team can see these files.
      </p>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
    </div>
  );
}
