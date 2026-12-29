import React from "react";

export function Button({ children, variant = "default", ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "default" | "primary" }) {
  const cls = variant === "primary" ? "btn btn-primary" : "btn";
  return <button className={cls} {...props}>{children}</button>;
}
