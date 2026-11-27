import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Readable message from an unknown thrown value. */
export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return typeof err === "string" ? err : "Unknown error";
}

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
