import type { MetadataRoute } from "next";

/** Pages may be read, so the "noindex" on each of them is seen. Private ones need a sign-in anyway. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/" } };
}
