import { useId, type ComponentProps, type ReactNode } from "react";

const control =
  "block min-h-11 w-full rounded-md border bg-paper px-3 py-2 text-base placeholder:text-muted focus:outline-2 focus:outline-offset-0 focus:outline-ink/40";
const border = (error?: string) => (error ? "border-reject" : "border-field hover:border-ink");

interface Shared {
  label: string;
  hint?: string;
  error?: string;
}

const Wrapper = ({ id, label, hint, error, children }: Shared & { id: string; children: ReactNode }) => (
  <div>
    <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
      {label}
    </label>
    {children}
    {(error || hint) && (
      <p id={`${id}-note`} className={`mt-1.5 text-sm ${error ? "text-reject" : "text-muted"}`}>
        {error || hint}
      </p>
    )}
  </div>
);

const describe = (id: string, { hint, error }: Omit<Shared, "label">) => ({
  id,
  "aria-invalid": error ? true : undefined,
  "aria-describedby": error || hint ? `${id}-note` : undefined,
});

export const Field = ({ label, hint, error, className = "", ...props }: Shared & ComponentProps<"input">) => {
  const id = useId();
  return (
    <Wrapper id={id} label={label} hint={hint} error={error}>
      <input
        {...describe(id, { hint, error })}
        className={`${control} ${border(error)} ${className}`}
        {...props}
      />
    </Wrapper>
  );
};

export const TextAreaField = ({ label, hint, error, ...props }: Shared & ComponentProps<"textarea">) => {
  const id = useId();
  return (
    <Wrapper id={id} label={label} hint={hint} error={error}>
      <textarea {...describe(id, { hint, error })} className={`${control} ${border(error)}`} {...props} />
    </Wrapper>
  );
};

export const SelectField = ({ label, hint, error, ...props }: Shared & ComponentProps<"select">) => {
  const id = useId();
  return (
    <Wrapper id={id} label={label} hint={hint} error={error}>
      <select {...describe(id, { hint, error })} className={`${control} ${border(error)}`} {...props} />
    </Wrapper>
  );
};
