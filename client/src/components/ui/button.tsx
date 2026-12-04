import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Slot } from "radix-ui"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-md border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap motion-safe:transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 motion-safe:active:not-aria-[haspopup]:translate-y-px active:not-aria-[haspopup]:shadow-inner disabled:pointer-events-none disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-muted disabled:text-secondary-text disabled:opacity-100 aria-pressed:border-forest aria-pressed:bg-surface-muted aria-pressed:text-forest aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "border-forest bg-primary text-primary-foreground hover:border-forest-hover hover:bg-forest-hover active:border-forest-hover active:bg-forest-hover",
        outline:
          "border-line-hover bg-surface text-ink hover:border-forest hover:bg-surface-muted active:bg-secondary aria-expanded:border-forest aria-expanded:bg-surface-muted",
        brandOutline:
          "border-forest bg-surface text-forest hover:border-forest hover:bg-surface-muted active:border-forest active:bg-secondary aria-expanded:border-forest aria-expanded:bg-surface-muted",
        secondary:
          "border-line bg-secondary text-secondary-foreground hover:border-line-hover hover:bg-surface-muted active:bg-secondary/80 aria-expanded:border-line-hover aria-expanded:bg-surface-muted",
        ghost:
          "border-line bg-surface text-ink hover:border-line-hover hover:bg-surface-muted active:bg-secondary aria-expanded:border-forest aria-expanded:bg-surface-muted",
        destructive:
          "border-error-border bg-surface-error text-error-dark hover:border-error hover:bg-status-inactive active:bg-line-error focus-visible:ring-error-border",
        link: "border-transparent bg-transparent text-forest underline decoration-1 underline-offset-4 hover:bg-transparent hover:decoration-2 active:bg-transparent",
      },
      size: {
        default:
          "min-h-11 gap-2 px-3 has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        auth: "h-12 w-full gap-2 px-5 text-base font-semibold",
        authLink: "h-11 min-h-11 gap-1 px-1 text-sm",
        status: "h-11 min-h-11 gap-1.5 px-3 text-xs",
        icon: "size-11",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
