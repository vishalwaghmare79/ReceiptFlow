import type { ReactNode } from "react";

export const AuthCard = ({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: string;
  children: ReactNode;
}) => (
  <main className="grid min-h-dvh place-items-center px-4 py-10">
    <div className="w-full max-w-sm">
      <p className="mb-5 flex items-center justify-center gap-2.5 text-lg font-semibold">
        <img src="/icon.svg" alt="" className="size-8" />
        ReceiptFlow
      </p>
      <div className="torn rounded-t-lg bg-paper px-6 pt-7 sm:px-8">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {intro && <p className="mt-2 text-muted">{intro}</p>}
        <div className="mt-6 border-t border-dashed border-field/60 pt-6">{children}</div>
      </div>
    </div>
  </main>
);
