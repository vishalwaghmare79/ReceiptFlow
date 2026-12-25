import { useState } from "react";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";

export interface IssuedPassword {
  name: string;
  password: string;
}

export const TemporaryPassword = ({ issued, onClose }: { issued: IssuedPassword; onClose: () => void }) => {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    await navigator.clipboard.writeText(issued.password).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };

  return (
    <Dialog title={`Temporary password for ${issued.name}`} onClose={onClose}>
      <p className="select-all break-all rounded-md bg-tint px-4 py-3 font-mono text-lg">{issued.password}</p>
      <p className="mt-3">
        Give this to {issued.name} privately. It is shown only once, and they must replace it when they log
        in.
      </p>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="secondary" onClick={() => void copy()}>
          {copied ? "Copied" : "Copy"}
        </Button>
        <Button onClick={onClose}>Done</Button>
      </div>
    </Dialog>
  );
};
