"use client";

import type { ComponentProps } from "react";
import SubmitButton from "@/components/SubmitButton/SubmitButton";

/** A form's submit button that asks first. */
export default function ConfirmButton({ message, ...props }: ComponentProps<typeof SubmitButton> & { message: string }) {
  return (
    <SubmitButton
      {...props}
      onClick={(event) => {
        if (!window.confirm(message)) event.preventDefault();
      }}
    />
  );
}
