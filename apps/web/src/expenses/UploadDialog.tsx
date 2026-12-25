import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileText, ImagePlus } from "lucide-react";
import { useCallback, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { api } from "../lib/api";
import type { Expense } from "../lib/types";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { FormError } from "../ui/States";

const ACCEPTED = "image/jpeg,image/png,image/webp,application/pdf";
const MAX_BYTES = 10 * 1024 * 1024;

const Preview = ({ file }: { file: File }) => {
  const [failed, setFailed] = useState(false);

  // The browser keeps the file in memory until its address is given back.
  const showFile = useCallback(
    (image: HTMLImageElement | null) => {
      if (!image) return undefined;
      const address = URL.createObjectURL(file);
      image.src = address;
      return () => URL.revokeObjectURL(address);
    },
    [file],
  );

  if (!file.type.startsWith("image/") || failed) {
    return (
      <span className="flex flex-col items-center gap-2 px-4">
        <FileText size={32} strokeWidth={1.5} aria-hidden="true" />
        <span className="break-all text-center font-medium">{file.name}</span>
      </span>
    );
  }
  return (
    <img
      ref={showFile}
      alt="Your chosen receipt"
      onError={() => setFailed(true)}
      className="max-h-72 object-contain"
    />
  );
};

export const UploadDialog = ({ onClose }: { onClose: () => void }) => {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const tooLarge = file !== null && file.size > MAX_BYTES;

  const upload = useMutation({
    mutationFn: (receipt: File) => {
      const body = new FormData();
      body.append("receipt", receipt);
      return api<{ expense: Expense }>("POST", "/expenses", body);
    },
    onSuccess: ({ expense }) => {
      void client.invalidateQueries({ queryKey: ["expenses"] });
      void navigate(`/expenses/${expense.id}`);
    },
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (file && !tooLarge) upload.mutate(file);
  };

  return (
    <Dialog title="Add receipt" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="grid min-h-56 cursor-pointer place-items-center overflow-hidden rounded-md border border-dashed border-field bg-desk p-3 hover:border-ink has-focus-visible:outline-2 has-focus-visible:outline-ink">
          {file ? (
            <Preview key={`${file.name}-${file.lastModified}`} file={file} />
          ) : (
            <span className="flex flex-col items-center gap-2 text-center">
              <ImagePlus size={32} strokeWidth={1.5} aria-hidden="true" />
              <span className="font-medium">Take a photo or choose a file</span>
              <span className="text-sm text-muted">JPEG, PNG, WebP or PDF, up to 10 MB</span>
            </span>
          )}
          <input
            type="file"
            name="receipt"
            accept={ACCEPTED}
            className="sr-only"
            onChange={(event) => {
              upload.reset();
              setFile(event.target.files?.[0] ?? null);
            }}
          />
        </label>
        {tooLarge && (
          <p role="alert" className="text-sm text-reject">
            This file is larger than 10 MB. Choose a smaller one.
          </p>
        )}
        <FormError error={upload.error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!file || tooLarge} busy={upload.isPending}>
            {upload.isPending ? "Uploading..." : "Upload"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};
