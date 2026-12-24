export const iconNames = [
  "utensils", "coffee", "clapperboard", "train", "car", "house", "gift", "shirt", "heart", "music", "zap", "wifi", "dumbbell", "shield", "droplet",
  "phone", "tv", "receipt", "target", "plane", "laptop", "umbrella", "credit-card", "sofa", "graduation-cap", "paw", "bag", "basket", "circle",
] as const;
export type IconName = (typeof iconNames)[number];
export const colorNames = ["burgundy", "champagne", "midnight", "moss", "clay", "umber", "sage", "slate"] as const;

/** Offered during setup. Anything left blank is skipped. */
export const starterBudgets = [
  { name: "Food", icon: "utensils", color: "burgundy" },
  { name: "Fun", icon: "clapperboard", color: "champagne" },
  { name: "Transport", icon: "train", color: "midnight" },
  { name: "Home", icon: "house", color: "moss" },
  { name: "Groceries", icon: "basket", color: "clay" },
  { name: "Clothes", icon: "shirt", color: "umber" },
  { name: "Health", icon: "heart", color: "sage" },
] as const;
