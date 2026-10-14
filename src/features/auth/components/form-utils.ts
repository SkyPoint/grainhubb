import type { FormInstance } from "antd";

/** Pushes server-side field errors (Zod / domain) onto an antd form. */
export function applyFieldErrors(form: FormInstance, fieldErrors?: Record<string, string>) {
  if (!fieldErrors) return;
  form.setFields(
    Object.entries(fieldErrors).map(([name, message]) => ({ name, errors: [message] })),
  );
}
