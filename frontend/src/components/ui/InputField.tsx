import { Eye, EyeOff } from "lucide-react";
import { useId, useState, type InputHTMLAttributes } from "react";

export interface InputFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id"> {
  id?: string;
  label: string;
  hint?: string;
  error?: string;
  enablePasswordToggle?: boolean;
}

export function InputField({
  id,
  label,
  hint,
  error,
  type = "text",
  enablePasswordToggle = false,
  className = "",
  required,
  ...props
}: InputFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const [showPassword, setShowPassword] = useState(false);

  const isPasswordToggle = enablePasswordToggle && type === "password";
  const resolvedType = isPasswordToggle ? (showPassword ? "text" : "password") : type;

  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-sm font-semibold text-[#172B4D]">
        {label}
        {required ? (
          <span aria-hidden="true" className="ml-1 text-[#DC2626]">
            *
          </span>
        ) : null}
      </label>

      {hint ? (
        <span id={hintId} className="text-xs text-[#64748B]">
          {hint}
        </span>
      ) : null}

      <div className="relative">
        <input
          id={inputId}
          type={resolvedType}
          required={required}
          aria-invalid={error ? "true" : undefined}
          aria-describedby={describedBy}
          className={`w-full min-h-11.5 rounded-xl border bg-[#F5F9FE] px-3.5 py-2.5 text-sm sm:text-[15px] text-[#172B4D] placeholder:text-[#94A3B8] transition-colors ${
            isPasswordToggle ? "pr-24" : ""
          } ${
            error
              ? "border-[#DC2626] bg-[#FEF2F2]/40"
              : "border-[#E2EAF3] hover:border-[#60A5FA]/60 focus:bg-white focus:border-[#2563EB]"
          } ${className}`}
          {...props}
        />

        {isPasswordToggle ? (
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-pressed={showPassword}
            aria-label={showPassword ? "Hide password" : "Show password"}
            className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold text-[#172B4D] hover:bg-[#EDF5FC] transition-colors cursor-pointer"
          >
            {showPassword ? (
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{showPassword ? "Hide" : "Show"}</span>
          </button>
        ) : null}
      </div>

      {error ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-[#DC2626]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
