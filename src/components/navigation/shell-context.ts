import { createContext } from "react";

/** Where the "home" crumb in page headers leads: the signed-in user's own dashboard. */
export const HomeHrefContext = createContext("/");
