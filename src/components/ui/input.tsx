import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn("h-10 w-full rounded-lg border border-input bg-muted px-3 text-sm text-foreground placeholder:text-muted-foreground", className)}
      {...props}
    />
  ),
);
Input.displayName = "Input";
