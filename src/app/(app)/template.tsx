import { ViewTransition } from "react";

/** A template is new on every page, so each one can settle in as the last one leaves. */
export default function Template({ children }: { children: React.ReactNode }) {
  return <ViewTransition enter="page" exit="page" default="none"><div>{children}</div></ViewTransition>;
}
