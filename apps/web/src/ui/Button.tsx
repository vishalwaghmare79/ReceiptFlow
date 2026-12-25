import type { ComponentProps } from "react";

const VARIANTS = {
  primary: "bg-ink text-paper hover:bg-ink-strong",
  secondary: "border border-field bg-paper hover:border-ink",
  danger: "bg-reject text-paper hover:opacity-90",
  quiet: "hover:bg-tint",
  onDark: "border border-paper/60 hover:bg-paper hover:text-ink focus-visible:outline-paper",
};

interface Props extends ComponentProps<"button"> {
  variant?: keyof typeof VARIANTS;
  busy?: boolean;
}

export const Button = ({ variant = "primary", busy, disabled, className = "", ...props }: Props) => (
  <button
    type="button"
    disabled={disabled || busy}
    aria-busy={busy || undefined}
    className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-55 ${VARIANTS[variant]} ${className}`}
    {...props}
  />
);
