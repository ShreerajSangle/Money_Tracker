export const iconNames = [
  "utensils", "coffee", "clapperboard", "train", "car", "house", "gift", "shirt", "heart", "music", "zap", "wifi", "dumbbell", "shield", "droplet",
  "phone", "tv", "receipt", "target", "plane", "laptop", "umbrella", "credit-card", "sofa", "graduation-cap", "paw", "bag", "basket", "circle",
] as const;
export type IconName = (typeof iconNames)[number];
export const colorNames = ["burgundy", "champagne", "midnight", "moss", "clay", "umber", "sage", "slate"] as const;

/** Offered during setup. Anything left blank is skipped. */
export const starterBudgets = [
  { name: "Groceries", icon: "basket", color: "clay" },
  { name: "Eating out & takeaways", icon: "utensils", color: "burgundy" },
  { name: "Clothing", icon: "shirt", color: "umber" },
  { name: "Transport", icon: "train", color: "midnight" },
  { name: "Rent", icon: "house", color: "moss" },
  { name: "Utilities", icon: "zap", color: "champagne" },
  { name: "Household supplies", icon: "droplet", color: "slate" },
  { name: "Subscriptions", icon: "tv", color: "sage" },
  { name: "Entertainment", icon: "clapperboard", color: "champagne" },
  { name: "Miscellaneous", icon: "circle", color: "slate" },
] as const;
