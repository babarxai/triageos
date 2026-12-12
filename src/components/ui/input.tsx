import * as React from "react";
import { cn } from "@/lib/utils";

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, hasError, ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(
        "flex h-10 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500",
        hasError
          ? "border-red-300 focus-visible:border-red-500 focus-visible:ring-red-500/20"
          : "border-slate-200 focus-visible:border-blue-600 focus-visible:ring-blue-600/15",
        className
      )}
      {...props}
    />
  )
);
Input.displayName = "Input";
