import { cn } from "@/lib/utils";

interface BrandLogoProps {
  variant?: "dark" | "blue";
  className?: string;
}

export function BrandLogo({ variant = "blue", className }: BrandLogoProps) {
  return (
    <div
      className={cn(
        "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl shadow-xs",
        variant === "dark"
          ? "bg-slate-950 text-white"
          : "bg-blue-600 text-white",
        className
      )}
      aria-hidden="true"
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M4 6.5C4 5.67157 4.67157 5 5.5 5H18.5C19.3284 5 20 5.67157 20 6.5C20 7.32843 19.3284 8 18.5 8H13.5V18.5C13.5 19.3284 12.8284 20 12 20C11.1716 20 10.5 19.3284 10.5 18.5V8H5.5C4.67157 8 4 7.32843 4 6.5Z"
          fill="currentColor"
        />
        <circle cx="17.5" cy="16.5" r="2.5" fill="currentColor" fillOpacity="0.7" />
      </svg>
    </div>
  );
}
