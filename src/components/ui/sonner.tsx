import { useTheme } from "next-themes";
import { Toaster as Sonner, toast } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme();

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      /*
       * Keep it clear of the notch and the home indicator. Sonner's own
       * offsets are flat pixel values, so on a phone the stack sat under the
       * home indicator the same way the radix viewport sat under the status
       * bar. viewport-fit=cover in index.html is what makes env() non-zero.
       */
      offset={{
        top: "calc(1rem + env(safe-area-inset-top, 0px))",
        bottom: "calc(1rem + env(safe-area-inset-bottom, 0px))",
        left: "calc(1rem + env(safe-area-inset-left, 0px))",
        right: "calc(1rem + env(safe-area-inset-right, 0px))",
      }}
      mobileOffset={{
        top: "calc(1rem + env(safe-area-inset-top, 0px))",
        bottom: "calc(1rem + env(safe-area-inset-bottom, 0px))",
        left: "calc(1rem + env(safe-area-inset-left, 0px))",
        right: "calc(1rem + env(safe-area-inset-right, 0px))",
      }}
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg",
          description: "group-[.toast]:text-muted-foreground",
          actionButton: "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
        },
      }}
      {...props}
    />
  );
};

export { Toaster, toast };
