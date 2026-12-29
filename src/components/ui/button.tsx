import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

const buttonVariants = cva(
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/85",
        outline: "bg-primary text-primary-foreground hover:bg-primary/85",
        ghost: "bg-primary text-primary-foreground hover:bg-primary/85",
        muted: "bg-transparent text-[var(--muted-foreground)] hover:bg-muted hover:text-foreground",
        decline: "bg-[#292929] text-[#ff6b6b] hover:bg-[#333333]",
        destructive: "bg-primary text-[#a11b22] hover:bg-primary/85",
      },
      size: {
        default: "h-10 px-3.5 text-sm",
        sm: "h-8 px-3 text-xs",
        lg: "h-11 px-4 text-sm",
        icon: "size-9 text-sm",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants> & { asChild?: boolean };

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return <Comp ref={ref} className={buttonVariants({ variant, size, className })} {...props} />;
  },
);
Button.displayName = "Button";

export { Button };
